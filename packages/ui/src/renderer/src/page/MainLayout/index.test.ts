import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createRouter, createMemoryHistory } from 'vue-router'
import ElementPlus from 'element-plus'
import MainLayout from './index.vue'

const invoke = vi.fn()
const send = vi.fn()

const passthrough = (name: string) => ({ name, template: '<div><slot /></div>' })

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/:pathMatch(.*)*', component: { template: '<div />' } }
    ]
  })
}

const release = {
  releaseVersion: '9.9.9',
  releasePageUrl: 'https://example.com/release',
  assetUrl: 'https://example.com/asset.exe',
  assetName: 'asset.exe',
  releaseNote: 'note'
}

const skillScanWithUpdate = {
  bundledVersion: '1.0.0',
  tools: [
    {
      id: 'trae-cn',
      label: 'Trae CN',
      toolInstalled: true,
      skillDir: 'C:/home/.trae-cn/skills',
      status: 'outdated',
      installedVersion: '0.9.0',
      skills: []
    }
  ]
}

async function mountLayout({ withRelease = false, withSkillUpdate = false } = {}) {
  invoke.mockImplementation((channel: string) => {
    if (channel === 'check-update') {
      return Promise.resolve(withRelease ? release : null)
    }
    if (channel === 'get-task-manager-list') {
      return Promise.resolve({ workers: [] })
    }
    if (channel === 'skill-installer:scan') {
      return Promise.resolve(withSkillUpdate ? skillScanWithUpdate : null)
    }
    return Promise.resolve(undefined)
  })
  const router = makeRouter()
  router.push('/')
  await router.isReady()
  const wrapper = mount(MainLayout, {
    global: {
      plugins: [createPinia(), router, ElementPlus],
      stubs: {
        BossPart: passthrough('BossPart'),
        GlobalConfigPart: passthrough('GlobalConfigPart'),
        RunDataRecordPart: passthrough('RunDataRecordPart')
      }
    }
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  setActivePinia(createPinia())
  invoke.mockReset()
  send.mockReset()
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('MainLayout/index', () => {
  it('渲染侧边栏结构与当前版本信息', async () => {
    const wrapper = await mountLayout()
    const text = wrapper.text()
    expect(text).toContain('当前版本: 0.17.5(42)')
    expect(text).toContain('项目首页')
    expect(text).toContain('反馈问题')
  })

  it('渲染「安装/升级 AI Skill」入口，Skill 落后时显示 NEW', async () => {
    const latest = await mountLayout()
    expect(latest.text()).toContain('安装/升级 AI Skill')
    expect(latest.text()).not.toContain('NEW')

    const outdated = await mountLayout({ withSkillUpdate: true })
    expect(outdated.text()).toContain('安装/升级 AI Skill')
    expect(outdated.text()).toContain('NEW')
  })

  it('无可用新版本时不渲染更新提示区块', async () => {
    const wrapper = await mountLayout({ withRelease: false })
    expect(wrapper.text()).not.toContain('最新版本:')
  })

  it('点击“反馈问题”通过 IPC 发送反馈事件', async () => {
    const wrapper = await mountLayout()
    const btn = wrapper.findAll('button').find((b) => b.text().includes('反馈问题'))
    await btn!.trigger('click')
    expect(send).toHaveBeenCalledWith('send-feed-back-to-github-issue')
    expect(send).toHaveBeenCalledWith(
      'gtag',
      expect.objectContaining({ name: 'goto_feedback_clicked' })
    )
  })

  it('点击“项目首页”打开 GitHub 仓库外链', async () => {
    const wrapper = await mountLayout()
    const btn = wrapper.findAll('button').find((b) => b.text().includes('项目首页'))
    await btn!.trigger('click')
    expect(send).toHaveBeenCalledWith(
      'open-external-link',
      'https://github.com/geekgeekrun/geekgeekrun'
    )
  })

  it('存在新版本时渲染更新区块并可下载 / 查看外链', async () => {
    const wrapper = await mountLayout({ withRelease: true })
    const text = wrapper.text()
    expect(text).toContain('最新版本: 9.9.9')

    const downloadBtn = wrapper.findAll('button').find((b) => b.text().includes('从GitHub下载'))
    const viewBtn = wrapper.findAll('button').find((b) => b.text().includes('了解更新内容'))
    expect(downloadBtn).toBeTruthy()
    expect(viewBtn).toBeTruthy()

    await downloadBtn!.trigger('click')
    expect(send).toHaveBeenCalledWith('open-external-link', release.assetUrl)

    await viewBtn!.trigger('click')
    expect(send).toHaveBeenCalledWith('open-external-link', release.releasePageUrl)
  })
})
