import { test, expect } from './fixtures/electron-app'
import type { ElectronApplication, Page, Route } from '@playwright/test'

/** 在主进程用桩覆盖某个 invoke handler（幂等）。P4 切 HTTP 通道后大部分场景应改用 stubDaemonRecordsRoute。 */
async function stubHandle(app: ElectronApplication, channel: string, returnValue: unknown) {
  await app.evaluate(
    ({ ipcMain }, { channel, returnValue }) => {
      try {
        ipcMain.removeHandler(channel)
      } catch {
        // ignore
      }
      ipcMain.handle(channel, async () => returnValue)
    },
    { channel, returnValue }
  )
}

/**
 * 拦截数据页的两段式链路，返回假数据。
 *
 * P4 3.3 之后 5 个数据页的查询链路是两段：
 *   1. 渲染层经 IPC `get-daemon-endpoint` 让主进程现读锁文件拿 endpoint+token；
 *   2. 用 client-sdk 的 fetch 请求 `${endpoint}/api/records/<name>`。
 *
 * 测试环境没有真守护进程（锁文件不存在），第 1 步拿到 null 会让 queryRecords
 * 直接抛「守护进程未启动」，fetch 根本发不出去——只 stub HTTP 拦不到任何请求。
 * 所以这里必须两段都桩：stubHandle 覆盖 IPC handler 返回假 endpoint，
 * page.route 再拦浏览器侧 fetch（不关心端口与 token，按 URL 路径匹配）。
 *
 * 若 `seeds[name]` 未设，返回空结果（对那 5 条只验证列头、不验证行的用例已足够）。
 */
async function stubDaemonRecordsRoute(
  app: ElectronApplication,
  win: Page,
  seeds: Record<string, { data: unknown[]; totalItemCount: number; pageNo: number }> = {}
): Promise<void> {
  // 假端口无所谓——fetch 会被下面的 page.route 截获，不会真的发到网络上。
  await stubHandle(app, 'get-daemon-endpoint', {
    endpoint: 'http://127.0.0.1:39999',
    token: 'e2e-stub-token',
    pid: null,
    version: null
  })
  const handler = async (route: Route) => {
    // CORS：渲染层（localhost / file:// null origin）fetch 127.0.0.1 属跨域，
    // 带 Authorization 头会先发 OPTIONS preflight。stub 响应必须带 CORS 头，
    // 否则 Chromium 直接把响应判为 CORS 失败，数据进不了 JS（页面显示空表格）。
    const corsHeaders = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'Authorization, Content-Type'
    }
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders })
      return
    }
    const url = new URL(route.request().url())
    // /api/records/<name>  或  /api/records/job-history/<encryptId>
    const m = url.pathname.match(/\/api\/records(?:\/job-history)?\/([^/]+)\/?$/)
    if (!m) {
      await route.continue()
      return
    }
    const name = decodeURIComponent(m[1])
    const seeded = seeds[name]
    // client-sdk 直接 res.json()，外层消费 res.data / res.totalItemCount / res.pageNo
    const body = seeded ?? {
      data: [],
      totalItemCount: 0,
      pageNo: Number(url.searchParams.get('pageNo') || 1)
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders,
      body: JSON.stringify(body)
    })
  }
  await win.route('http://127.0.0.1:**/api/records/**', handler)
  await win.route('http://localhost:**/api/records/**', handler)
}

/**
 * MainLayout 下的数据表格页 E2E：开聊记录 / 标记不合适 / 职位库 / BOSS库 / 公司库。
 *
 * 这些页面挂载时经 守护进程 HTTP（client.queryRecords: name=autoStartChatRecord/
 * markAsNotSuitRecord/jobLibrary/bossLibrary/companyLibrary）查询本地 SQLite。用例：
 *   - 强制 hash 路由到该子页（对抗 BootstrapSplash 自动跳转竞态）；
 *   - 断言表格列头渲染（模板静态列头，空数据也应出现）——即验证「页面 + DB 查询链路」
 *     端到端可跑通、不报错；
 *   - 断言渲染进程无未捕获异常（若 HTTP 查 handler 抛错，会以 pageerror 暴露）。
 *
 * 隔离：运行时目录经 GEEKGEEKRUN_HOME 指向临时目录，public.db 建在其中，不碰真实数据；
 * 实际数据请求由 stubDaemonRecordsRoute 拦截返回空或种子，不依赖真的守护进程。
 */

async function openMainLayoutTab(win: Page, sub: string, probe: string | RegExp) {
  const hash = `#/main-layout/${sub}`

  // 先等 BootstrapSplash 的自动跳转**完成**：splash 挂载约 2s 后会无条件
  // router.replace('/main-layout')（重定向到默认子页）。若在它跳转前就把
  // hash 设到目标页，poll 虽能通过（子页已渲染），但随后 splash 的 replace
  // 会把页面拉回默认页——依赖行数据/分页这类“稍后才出现”的断言必挂。
  // 等 hash 进入 main-layout 即代表 splash 已让位于主布局，再切目标页就稳了。
  await expect
    .poll(
      () => win.evaluate(() => window.location.hash),
      { timeout: 20_000, intervals: [250], message: '等待 BootstrapSplash 自动跳转完成' }
    )
    .toContain('#/main-layout/')

  await expect
    .poll(
      async () => {
        await win.evaluate((h) => {
          if (window.location.hash !== h) window.location.hash = h
        }, hash)
        return win.getByText(probe).count()
      },
      { timeout: 25_000, intervals: [400], message: `等待渲染 ${hash}` }
    )
    .toBeGreaterThan(0)
}

interface TablePage {
  sub: string
  /** 用于等待渲染 + 该页较独特的列头 */
  probe: string
  /** 断言存在的列头 */
  headers: string[]
}

const TABLE_PAGES: TablePage[] = [
  { sub: 'StartChatRecord', probe: '职位分类', headers: ['公司', '职位名称', 'BOSS'] },
  { sub: 'MarkAsNotSuitRecord', probe: '不合适原因', headers: ['公司', '不合适原因'] },
  { sub: 'JobLibrary', probe: '职位分类', headers: ['公司', '职位名称'] },
  { sub: 'BossLibrary', probe: 'BOSS身份', headers: ['公司', 'BOSS身份'] },
  { sub: 'CompanyLibrary', probe: '所在行业', headers: ['公司', '所在行业', '融资情况'] }
]

test.describe('数据表格页（本地 SQLite 视图）', () => {
  for (const page of TABLE_PAGES) {
    test(`${page.sub}：表格页渲染且列头正确、DB 查询链路无异常`, async ({ electronApp, mainWindow }) => {
      const pageErrors: string[] = []
      mainWindow.on('pageerror', (err) => pageErrors.push(String(err)))

      // 提前拦截守护进程 HTTP：5 页在挂载时都会发 queryRecords，没有真守护进程会抛 404/500。
      // 不种任何数据，只回空结构——列头是模板静态内容，照样能断言。
      await stubDaemonRecordsRoute(electronApp, mainWindow)

      await openMainLayoutTab(mainWindow, page.sub, page.probe)

      for (const header of page.headers) {
        await expect(mainWindow.getByText(header, { exact: true }).first()).toBeVisible()
      }

      expect(pageErrors, `渲染进程存在未捕获异常：\n${pageErrors.join('\n')}`).toEqual([])
    })
  }

  test('开聊记录：有数据时渲染表格行并显示分页总数', async ({ electronApp, mainWindow }) => {
    // 打桩守护进程 HTTP 的 queryRecords('autoStartChatRecord') 返回若干行 + 总数（>单页容量），
    // 以驱动表格渲染与分页显示。DB 链路本身由 sqlite-plugin 单测覆盖，
    // 这里 E2E 验证「视图渲染行 + 分页」。
    const seededRows = [
      {
        companyName: '测试公司甲',
        jobName: '前端工程师',
        positionName: '前端开发',
        bossName: '张经理',
        bossTitle: '技术负责人',
        salaryLow: 20,
        salaryHigh: 40,
        salaryMonth: 14,
        experienceName: '3-5年',
        date: '2026-01-01 10:00:00',
        encryptJobId: 'enc-1'
      },
      {
        companyName: '测试公司乙',
        jobName: '后端工程师',
        positionName: '后端开发',
        bossName: '李主管',
        bossTitle: 'HR',
        salaryLow: 25,
        salaryHigh: 50,
        salaryMonth: 13,
        experienceName: '5-10年',
        date: '2026-01-02 11:00:00',
        encryptJobId: 'enc-2'
      }
    ]
    await stubDaemonRecordsRoute(electronApp, mainWindow, {
      autoStartChatRecord: { data: seededRows, totalItemCount: 250, pageNo: 1 }
    })

    await openMainLayoutTab(mainWindow, 'StartChatRecord', '职位分类')

    // 行渲染
    await expect(mainWindow.getByText('测试公司甲').first()).toBeVisible()
    await expect(mainWindow.getByText('前端工程师').first()).toBeVisible()
    await expect(mainWindow.getByText('测试公司乙').first()).toBeVisible()
    // 分页显示总数 250
    await expect(mainWindow.locator('.el-pagination')).toContainText('250')
  })
})
