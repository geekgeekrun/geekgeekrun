import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// 避免加载真实的 BootstrapSplash 组件（其静态被 router 引用，并会拉取图片资源等）。
vi.mock('@renderer/page/BootstrapSplash/index.vue', () => ({
  default: { name: 'BootstrapSplash', render: () => null }
}))
// gtag 依赖 electron 全局，mock 掉以便断言埋点调用。
vi.mock('@renderer/utils/gtag', () => ({
  gtagRenderer: vi.fn()
}))

import router from './index'
import { gtagRenderer } from '@renderer/utils/gtag'

const mockedGtag = vi.mocked(gtagRenderer)

describe('router 路由表', () => {
  const topRoutes = router.options.routes

  it('顶层路由包含全部预期路径', () => {
    const paths = topRoutes.map((r) => r.path)
    expect(paths).toEqual(
      expect.arrayContaining([
        '/first-run-readme',
        '/cookieAssistant',
        '/browserAssistant',
        '/browserAutoFind',
        '/browserDownloadProgress',
        '/llmConfig',
        '/resumeEditor',
        '/readNoReplyReminderLlmMock',
        '/commonJobConditionConfig',
        '/main-layout',
        '/geekAutoStartChatWithBoss',
        '/'
      ])
    )
  })

  it('/main-layout 定义了默认重定向与子路由', () => {
    const mainLayout = topRoutes.find((r) => r.path === '/main-layout')!
    expect(mainLayout.redirect).toBe('/main-layout/GeekAutoStartChatWithBoss')
    const childPaths = (mainLayout.children ?? []).map((c) => c.path)
    expect(childPaths).toEqual(
      expect.arrayContaining([
        'taskManager',
        'GeekAutoStartChatWithBoss',
        'ReadNoReplyReminder',
        'StartChatRecord',
        'MarkAsNotSuitRecord',
        'JobLibrary',
        'BossLibrary',
        'CompanyLibrary'
      ])
    )
  })

  it('/geekAutoStartChatWithBoss 含三个运行态子路由', () => {
    const parent = topRoutes.find((r) => r.path === '/geekAutoStartChatWithBoss')!
    const childPaths = (parent.children ?? []).map((c) => c.path)
    expect(childPaths).toEqual([
      'prepareRun',
      'runningStatus',
      'runningStatusForReadNoReplyReminder'
    ])
  })

  it('每个具名路由都带有 meta.title', () => {
    for (const r of topRoutes) {
      // main-layout 作为纯布局父级仅重定向，可无 title
      if (r.redirect) continue
      if (r.children && !r.meta) continue
      expect(r.meta?.title, `route ${r.path} 缺少 title`).toBeTruthy()
    }
  })

  it('getRoutes 展开后包含根路径记录', () => {
    const all = router.getRoutes()
    expect(all.some((r) => r.path === '/')).toBe(true)
  })
})

describe('router afterEach 副作用', () => {
  beforeEach(() => {
    mockedGtag.mockClear()
  })

  afterEach(() => {
    mockedGtag.mockClear()
  })

  it('导航后依据 meta.title 设置 document.title 并上报埋点', async () => {
    await router.push('/')
    await router.isReady()

    expect(document.title).toBe('你的职场大机密 - GeekGeekRun 牛人快跑')
    expect(mockedGtag).toHaveBeenCalledWith(
      'router_path_changed',
      expect.objectContaining({ to_path: '/' })
    )
    expect(mockedGtag).toHaveBeenCalledWith(
      'page_view',
      expect.objectContaining({ page_title: document.title })
    )
  })
})
