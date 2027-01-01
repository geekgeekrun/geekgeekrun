import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import gtag from './gtag'
import { getAutostart, setAutostart } from './autostart'
import {
  applyNativeThemeScheme,
  writeAppearanceScheme,
  getWindowBackgroundColor
} from './appearance-theme'
import { registerFilterAuthoringIpc } from '../features/filter-authoring/ipc'
import { registerSkillInstallerIpc } from '../features/skillInstaller/ipc'
import { focusActiveModalChildWindow } from '../features/modal-child/block-parent'
import buildInfo from '../../common/build-info.json'
import os from 'node:os'
import fs from 'node:fs'
import {
  ensureStorageFileExist,
  writeStorageFile,
  configFileNameList,
  readConfigFile,
  readLegacyCommonConfigFile,
  readLegacyTargetCompanyListFile,
  readStorageFile
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import {
  needsTargetCompanyListMigration,
  resolveBossConfigForDisplay
} from '@geekgeekrun/geek-auto-start-chat-with-boss/boss-config-migration.mjs'
import {
  getEnabledCommonConfigGroups,
  isCommonConfigCompaniesEnabled
} from '@geekgeekrun/geek-auto-start-chat-with-boss/common-job-condition-migration.mjs'

/**
 * 本进程是否已注册过。
 *
 * `ipcMain.handle` 对同一通道二次注册会抛「Attempted to register a second handler」，
 * 而本函数现在有两个调用方（设置窗流程、独立助手引导）。进程内只需一份。
 */
let initialized = false

/** 仅供测试重置进程级状态 */
export function __resetPublicIpcForTest(): void {
  initialized = false
}

export default function initPublicIpc() {
  if (initialized) {
    return
  }
  initialized = true

  registerFilterAuthoringIpc()
  registerSkillInstallerIpc()

  // 开机自启：读写都返回**实际**状态，由渲染层据此显示可用性与原因
  ipcMain.handle('get-autostart', () => getAutostart())
  ipcMain.handle('set-autostart', (_ev, enabled: boolean) => setAutostart(Boolean(enabled)))

  // 外观主题镜像 + nativeTheme 同步：渲染层写入 localStorage 时通知主进程，
  // 用于后续窗口背景色、现有窗口背景色以及原生标题栏/菜单。
  ipcMain.handle('appearance-theme:set', (_ev, scheme: unknown) => {
    writeAppearanceScheme(scheme)
    const result = applyNativeThemeScheme(scheme)
    const backgroundColor = getWindowBackgroundColor()
    try {
      if (typeof BrowserWindow.getAllWindows === 'function') {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) win.setBackgroundColor(backgroundColor)
        }
      }
    } catch {
      // 测试替身或窗口销毁竞态下忽略
    }
    return result
  })

  ipcMain.on(
    'update-window-size',
    (
      ev,
      size: {
        width: number
        height: number
        animate?: boolean
      }
    ) => {
      const win = BrowserWindow.fromWebContents(ev.sender)
      if (!win) {
        return
      }
      win.setMinimumSize(size.width, size.height)
      win.setSize(size.width, size.height, size.animate)
    }
  )
  ipcMain.on('open-external-link', (_, link) => {
    shell.openExternal(link, {
      activate: true
    })
  })
  // 父窗口点击遮罩时，把焦点交还当前打开的模态子窗口（配置向导/简历维护等）。
  ipcMain.handle('modal-child:focus', () => focusActiveModalChildWindow())
  ipcMain.on('gtag', (ev, { name, params } = {}) => {
    gtag(name, {
      ...params,
      electron_log_source: 'renderer'
    })
  })
  ipcMain.on('send-feed-back-to-github-issue', (ev, payload) => {
    const getIssueUrlWithBody = (issueBody: string = '') => {
      const baseUrl = `https://github.com/geekgeekrun/geekgeekrun/issues/new`
      issueBody = issueBody || ''
      if (!issueBody || !issueBody.trim()) {
        return baseUrl
      }
      const urlObj = new URL(baseUrl)
      urlObj.searchParams.append('body', issueBody)

      return urlObj.toString()
    }

    shell.openExternal(
      getIssueUrlWithBody(`\n\n\n-----
版本号：${buildInfo.version}(${buildInfo.buildVersion})
提交：${buildInfo.buildHash.substring(0, 6)}
操作系统信息: \`${os.type()}\` / \`${os.release()}\` / \`${os.arch()}\``),
      {
        activate: true
      }
    )
  })

  ipcMain.handle('read-storage-file', async (ev, payload) => {
    ensureStorageFileExist()
    return await readStorageFile(payload.fileName)
  })

  ipcMain.handle('write-storage-file', async (ev, payload) => {
    ensureStorageFileExist()
    return await writeStorageFile(payload.fileName, JSON.parse(payload.data))
  })
  ipcMain.handle('get-os-platform', () => {
    return os.platform()
  })
  ipcMain.handle('choose-file', (ev, { fileChooserConfig }) => {
    if (!fileChooserConfig) {
      fileChooserConfig = {}
    }
    const win = BrowserWindow.fromWebContents(ev.sender)
    if (!win) {
      return dialog.showOpenDialog(fileChooserConfig)
    } else {
      return dialog.showOpenDialog(win, fileChooserConfig)
    }
  })
  ipcMain.handle('check-executable-file', (ev, filePath: string) => {
    if (!filePath?.trim()) {
      return {
        message: '文件名无效'
      }
    }
    if (!fs.existsSync(filePath)) {
      return {
        message: '文件不存在'
      }
    }
    if (!fs.statSync(filePath).isFile()) {
      const messageSeg = ['文件不是可执行文件']
      if (os.platform() === 'darwin') {
        messageSeg.push(
          'macOS 平台，可执行文件位于“App包.app/Contents/MacOS/ 文件夹下”，而不是“App包.app”文件夹整体'
        )
      }
      return {
        message: messageSeg.join('；')
      }
    }
    return null
  })

  ipcMain.handle('fetch-config-file-content', async () => {
    const configFileContentList = configFileNameList.map((fileName) => {
      return readConfigFile(fileName)
    })
    const result = {
      config: {}
    }

    configFileNameList.forEach((fileName, index) => {
      result.config[fileName] = configFileContentList[index]
    })

    // 配置迁移的 UI 回填：只改返回值，不写盘。版本号与共享开关保留，供保存时
    // 真正完成迁移。公司名单版本迁移在前，共享值可覆盖旧名单。
    const bossConfig = result.config['boss.json']
    if (bossConfig) {
      const targetMigrationPending = needsTargetCompanyListMigration(bossConfig)
      const switches = bossConfig.fieldsForUseCommonConfig
      const commonMigrationPending =
        getEnabledCommonConfigGroups(switches).length || isCommonConfigCompaniesEnabled(switches)
      if (targetMigrationPending || commonMigrationPending) {
        const resolved = resolveBossConfigForDisplay(bossConfig, {
          legacyTargetCompanyList: targetMigrationPending
            ? readLegacyTargetCompanyListFile()
            : null,
          sharedCommonConfig: commonMigrationPending ? readLegacyCommonConfigFile() : null
        })
        result.config['boss.json'] = resolved.bossConfig
      }
    }

    return result
  })
}
