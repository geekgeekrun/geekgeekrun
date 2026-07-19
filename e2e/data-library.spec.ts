import { test, expect } from './fixtures/electron-app'
import type { Page } from '@playwright/test'

/**
 * MainLayout 下的数据表格页 E2E：开聊记录 / 标记不合适 / 职位库 / BOSS库 / 公司库。
 *
 * 这些页面挂载时经 IPC（get-auto-start-chat-record / get-mark-as-not-suit-record /
 * get-job-library / get-boss-library / get-company-library）查询本地 SQLite。用例：
 *   - 强制 hash 路由到该子页（对抗 BootstrapSplash 自动跳转竞态）；
 *   - 断言表格列头渲染（模板静态列头，空数据也应出现）——即验证「页面 + DB 查询链路」
 *     端到端可跑通、不报错；
 *   - 断言渲染进程无未捕获异常（若 DB 查询 handler 抛错，会以 pageerror 暴露）。
 *
 * 隔离：运行时目录经 GEEKGEEKRUN_HOME 指向临时目录，public.db 建在其中，不碰真实数据；
 * 无种子数据，故断言列头而非具体行。
 */

async function openMainLayoutTab(win: Page, sub: string, probe: string | RegExp) {
  const hash = `#/main-layout/${sub}`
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
  { sub: 'MarkAsNotSuitRecord', probe: '标记原因', headers: ['公司', '标记原因'] },
  { sub: 'JobLibrary', probe: '职位分类', headers: ['公司', '职位名称'] },
  { sub: 'BossLibrary', probe: 'BOSS身份', headers: ['公司', 'BOSS身份'] },
  { sub: 'CompanyLibrary', probe: '所在行业', headers: ['公司', '所在行业', '融资情况'] }
]

test.describe('数据表格页（本地 SQLite 视图）', () => {
  for (const page of TABLE_PAGES) {
    test(`${page.sub}：表格页渲染且列头正确、DB 查询链路无异常`, async ({ mainWindow }) => {
      const pageErrors: string[] = []
      mainWindow.on('pageerror', (err) => pageErrors.push(String(err)))

      await openMainLayoutTab(mainWindow, page.sub, page.probe)

      for (const header of page.headers) {
        await expect(mainWindow.getByText(header, { exact: true }).first()).toBeVisible()
      }

      expect(pageErrors, `渲染进程存在未捕获异常：\n${pageErrors.join('\n')}`).toEqual([])
    })
  }
})
