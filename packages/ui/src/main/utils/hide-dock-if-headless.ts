import { app, BrowserWindow } from 'electron'
import { applyDockPolicy } from './dock-visibility'

/**
 * 副作用模块：被 `main/index.ts` **最先**引入，在任何重模块加载之前就按进程类型处置 Dock 图标。
 *
 * 越晚藏，图标闪得越久（见 `dock-visibility.ts` 的实测表）。静态 import 在打包后按书写顺序执行，
 * 所以必须放在入口的 import 列表靠前的位置——有一条测试专门守着这个顺序。
 */
applyDockPolicy({
  app: app as never,
  argv: process.argv,
  countWindows: () => BrowserWindow.getAllWindows().length
})
