import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import os from 'node:os'

// —— Electron 替身：ipcMain 把注册的处理器收集进 registry 以便逐一调用 ——
const onHandlers = new Map<string, (...args: unknown[]) => unknown>()
const handleHandlers = new Map<string, (...args: unknown[]) => unknown>()

const electronMock = vi.hoisted(() => ({
  fromWebContents: vi.fn(),
  openExternal: vi.fn(),
  showOpenDialog: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: {
    on: (channel: string, fn: (...args: unknown[]) => unknown) => onHandlers.set(channel, fn),
    handle: (channel: string, fn: (...args: unknown[]) => unknown) =>
      handleHandlers.set(channel, fn),
    removeHandler: (channel: string) => handleHandlers.delete(channel)
  },
  BrowserWindow: { fromWebContents: electronMock.fromWebContents },
  shell: { openExternal: electronMock.openExternal },
  dialog: { showOpenDialog: electronMock.showOpenDialog }
}))

// gtag：默认导出可能触发懒加载的 Analytics，替身化以隔离
const gtagMock = vi.hoisted(() => vi.fn())
vi.mock('./gtag', () => ({ default: gtagMock }))

// build-info.json：固定内容便于断言反馈链接
vi.mock('../../common/build-info.json', () => ({
  default: { version: '9.9.9', buildVersion: '123', buildHash: 'abcdef0123456789' }
}))

// node:fs：替身化文件存在性/类型检查
const fsMock = vi.hoisted(() => ({
  existsSync: vi.fn(),
  statSync: vi.fn()
}))
vi.mock('node:fs', () => ({
  default: { existsSync: fsMock.existsSync, statSync: fsMock.statSync }
}))

// runtime-file-utils：替身化所有配置/存储读写
const runtimeMock = vi.hoisted(() => ({
  ensureStorageFileExist: vi.fn(),
  writeStorageFile: vi.fn(),
  readConfigFile: vi.fn(),
  readLegacyCommonConfigFile: vi.fn(),
  readLegacyTargetCompanyListFile: vi.fn(),
  readStorageFile: vi.fn(),
  configFileNameList: ['boss.json', 'llm.json']
}))
vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs', () => ({
  ensureStorageFileExist: runtimeMock.ensureStorageFileExist,
  writeStorageFile: runtimeMock.writeStorageFile,
  readStorageFile: runtimeMock.readStorageFile,
  readConfigFile: runtimeMock.readConfigFile,
  readLegacyCommonConfigFile: runtimeMock.readLegacyCommonConfigFile,
  readLegacyTargetCompanyListFile: runtimeMock.readLegacyTargetCompanyListFile,
  configFileNameList: runtimeMock.configFileNameList
}))

import initPublicIpc, { __resetPublicIpcForTest } from './initPublicIpc'

beforeEach(() => {
  onHandlers.clear()
  handleHandlers.clear()
  electronMock.fromWebContents.mockReset()
  electronMock.openExternal.mockReset()
  electronMock.showOpenDialog.mockReset().mockResolvedValue({ canceled: true, filePaths: [] })
  gtagMock.mockReset()
  fsMock.existsSync.mockReset()
  fsMock.statSync.mockReset()
  runtimeMock.ensureStorageFileExist.mockReset()
  runtimeMock.writeStorageFile.mockReset().mockResolvedValue(undefined)
  runtimeMock.readStorageFile.mockReset().mockResolvedValue({ ok: true })
  runtimeMock.readConfigFile.mockReset().mockImplementation((name: string) =>
    name === 'boss.json' ? { name, configVersion: 1, expectCompanies: [] } : { name }
  )
  runtimeMock.readLegacyCommonConfigFile.mockReset().mockReturnValue(null)
  runtimeMock.readLegacyTargetCompanyListFile.mockReset().mockReturnValue(null)
  // initPublicIpc 现在在进程内只注册一次（它有两个调用方：设置窗流程与独立助手引导），
  // 每个用例都要重新注册才能拿到新的假 handler
  __resetPublicIpcForTest()
  initPublicIpc()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('initPublicIpc —— 处理器注册', () => {
  it('注册全部 on / handle 通道', () => {
    expect([...onHandlers.keys()]).toEqual(
      expect.arrayContaining([
        'update-window-size',
        'open-external-link',
        'gtag',
        'send-feed-back-to-github-issue'
      ])
    )
    expect([...handleHandlers.keys()]).toEqual(
      expect.arrayContaining([
        'read-storage-file',
        'write-storage-file',
        'get-os-platform',
        'choose-file',
        'check-executable-file',
        'fetch-config-file-content'
      ])
    )
  })
})

describe('update-window-size', () => {
  it('存在窗口时设置最小尺寸与尺寸', () => {
    const win = { setMinimumSize: vi.fn(), setSize: vi.fn() }
    electronMock.fromWebContents.mockReturnValue(win)
    onHandlers.get('update-window-size')!({ sender: 'S' }, { width: 800, height: 600, animate: true })
    expect(win.setMinimumSize).toHaveBeenCalledWith(800, 600)
    expect(win.setSize).toHaveBeenCalledWith(800, 600, true)
  })

  it('无窗口时静默返回', () => {
    electronMock.fromWebContents.mockReturnValue(null)
    expect(() =>
      onHandlers.get('update-window-size')!({ sender: 'S' }, { width: 1, height: 1 })
    ).not.toThrow()
  })
})

describe('open-external-link', () => {
  it('用 activate 打开外部链接', () => {
    onHandlers.get('open-external-link')!({}, 'https://foo.bar')
    expect(electronMock.openExternal).toHaveBeenCalledWith('https://foo.bar', { activate: true })
  })
})

describe('gtag', () => {
  it('透传事件名与参数并附带 renderer 来源标记', () => {
    onHandlers.get('gtag')!({}, { name: 'my_event', params: { a: 1 } })
    expect(gtagMock).toHaveBeenCalledWith('my_event', { a: 1, electron_log_source: 'renderer' })
  })
})

describe('send-feed-back-to-github-issue', () => {
  it('打开带版本/提交/系统信息 body 的 GitHub issue 链接', () => {
    onHandlers.get('send-feed-back-to-github-issue')!({}, {})
    expect(electronMock.openExternal).toHaveBeenCalledTimes(1)
    const [url, opts] = electronMock.openExternal.mock.calls[0]
    const urlObj = new URL(url as string)
    expect(urlObj.origin + urlObj.pathname).toBe('https://github.com/geekgeekrun/geekgeekrun/issues/new')
    const body = urlObj.searchParams.get('body')!
    expect(body).toContain('9.9.9(123)')
    expect(body).toContain('abcdef') // buildHash 前 6 位
    expect(opts).toEqual({ activate: true })
  })
})

describe('get-os-platform', () => {
  it('返回当前平台', () => {
    expect(handleHandlers.get('get-os-platform')!()).toBe(os.platform())
  })
})

describe('check-executable-file', () => {
  it('空路径 → 文件名无效', () => {
    expect(handleHandlers.get('check-executable-file')!({}, '   ')).toEqual({ message: '文件名无效' })
  })

  it('文件不存在 → 文件不存在', () => {
    fsMock.existsSync.mockReturnValue(false)
    expect(handleHandlers.get('check-executable-file')!({}, '/no/such')).toEqual({
      message: '文件不存在'
    })
  })

  it('存在但非文件 → 文件不是可执行文件', () => {
    fsMock.existsSync.mockReturnValue(true)
    fsMock.statSync.mockReturnValue({ isFile: () => false })
    const result = handleHandlers.get('check-executable-file')!({}, '/some/dir') as {
      message: string
    }
    expect(result.message).toContain('文件不是可执行文件')
  })

  it('存在且为文件 → 返回 null', () => {
    fsMock.existsSync.mockReturnValue(true)
    fsMock.statSync.mockReturnValue({ isFile: () => true })
    expect(handleHandlers.get('check-executable-file')!({}, '/bin/app')).toBeNull()
  })
})

describe('choose-file', () => {
  it('存在窗口时以窗口为父弹出选择框', async () => {
    const win = {}
    electronMock.fromWebContents.mockReturnValue(win)
    await handleHandlers.get('choose-file')!({ sender: 'S' }, { fileChooserConfig: { title: 't' } })
    expect(electronMock.showOpenDialog).toHaveBeenCalledWith(win, { title: 't' })
  })

  it('无窗口时无父弹出，且缺省 config 时用空对象', async () => {
    electronMock.fromWebContents.mockReturnValue(null)
    await handleHandlers.get('choose-file')!({ sender: 'S' }, {})
    expect(electronMock.showOpenDialog).toHaveBeenCalledWith({})
  })
})

describe('storage handlers', () => {
  it('read-storage-file 先确保存在再读取', async () => {
    const res = await handleHandlers.get('read-storage-file')!({}, { fileName: 'boss.json' })
    expect(runtimeMock.ensureStorageFileExist).toHaveBeenCalled()
    expect(runtimeMock.readStorageFile).toHaveBeenCalledWith('boss.json')
    expect(res).toEqual({ ok: true })
  })

  it('write-storage-file 解析 JSON 后写入', async () => {
    await handleHandlers.get('write-storage-file')!(
      {},
      { fileName: 'boss.json', data: '{"k":1}' }
    )
    expect(runtimeMock.ensureStorageFileExist).toHaveBeenCalled()
    expect(runtimeMock.writeStorageFile).toHaveBeenCalledWith('boss.json', { k: 1 })
  })
})

describe('fetch-config-file-content', () => {
  it('按 configFileNameList 逐一读取并组装成 config 映射', async () => {
    const res = (await handleHandlers.get('fetch-config-file-content')!()) as {
      config: Record<string, unknown>
    }
    expect(runtimeMock.readConfigFile).toHaveBeenCalledWith('boss.json')
    expect(runtimeMock.readConfigFile).toHaveBeenCalledWith('llm.json')
    expect(res.config).toEqual({
      'boss.json': { name: 'boss.json', configVersion: 1, expectCompanies: [] },
      'llm.json': { name: 'llm.json' }
    })
    expect(res.config).not.toHaveProperty('target-company-list.json')
  })

  it('存在遗留开关时把共享值回填进返回值，但不修改开关', async () => {
    runtimeMock.readConfigFile.mockImplementation((name: string) => {
      if (name === 'boss.json') {
        return {
          expectCityList: ['旧城市'],
          expectSalaryLow: 10,
          fieldsForUseCommonConfig: { city: true, salary: true, expectCompanies: true }
        }
      }
      return { name }
    })
    runtimeMock.readLegacyCommonConfigFile.mockReturnValue({
      expectCityList: ['北京', '上海'],
      expectSalaryCalculateWay: 2,
      expectSalaryLow: 30,
      expectSalaryHigh: 50,
      expectCompanies: ['新公司A', '新公司B']
    })

    const res = (await handleHandlers.get('fetch-config-file-content')!()) as {
      config: Record<string, any>
    }
    expect(res.config['boss.json'].expectCityList).toEqual(['北京', '上海'])
    expect(res.config['boss.json'].expectSalaryLow).toBe(30)
    expect(res.config['boss.json'].expectSalaryHigh).toBe(50)
    expect(res.config['boss.json'].expectCompanies).toEqual(['新公司A', '新公司B'])
    // 开关保留，渲染层据此在保存时完成迁移
    expect(res.config['boss.json'].fieldsForUseCommonConfig).toEqual({
      city: true,
      salary: true,
      expectCompanies: true
    })
  })

  it('旧公司名单回填 boss.expectCompanies，但不写版本号', async () => {
    runtimeMock.readConfigFile.mockImplementation((name: string) => {
      if (name === 'boss.json') return { expectCompanies: ['已有'] }
      return { name }
    })
    runtimeMock.readLegacyTargetCompanyListFile.mockReturnValue(['旧 A', '旧 B'])

    const res = (await handleHandlers.get('fetch-config-file-content')!()) as {
      config: Record<string, any>
    }
    expect(res.config['boss.json'].expectCompanies).toEqual(['旧 A', '旧 B'])
    expect(res.config['boss.json']).not.toHaveProperty('configVersion')
  })

  it('版本号已满足时不读取旧公司名单', async () => {
    runtimeMock.readConfigFile.mockImplementation((name: string) => {
      if (name === 'boss.json') return { configVersion: 1, expectCompanies: ['现有'] }
      return { name }
    })
    runtimeMock.readLegacyTargetCompanyListFile.mockReturnValue(['旧文件'])

    const res = (await handleHandlers.get('fetch-config-file-content')!()) as {
      config: Record<string, any>
    }
    expect(res.config['boss.json'].expectCompanies).toEqual(['现有'])
    expect(runtimeMock.readLegacyTargetCompanyListFile).not.toHaveBeenCalled()
  })

  it('没有遗留开关时不读取共享文件', async () => {
    await handleHandlers.get('fetch-config-file-content')!()
    expect(runtimeMock.readLegacyCommonConfigFile).not.toHaveBeenCalled()
  })

  it('共享文件缺失时保持私有值不变', async () => {
    runtimeMock.readConfigFile.mockImplementation((name: string) => {
      if (name === 'boss.json') {
        return {
          expectCityList: ['旧城市'],
          fieldsForUseCommonConfig: { city: true, expectCompanies: true }
        }
      }
      return { name }
    })
    runtimeMock.readLegacyCommonConfigFile.mockReturnValue(null)

    const res = (await handleHandlers.get('fetch-config-file-content')!()) as {
      config: Record<string, any>
    }
    expect(res.config['boss.json'].expectCityList).toEqual(['旧城市'])
    expect(res.config['boss.json'].expectCompanies).toEqual([])
  })
})
