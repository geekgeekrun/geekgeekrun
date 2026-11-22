#!/usr/bin/env node
/**
 * P5 组 6.1 静态断言：worker 入口的传递依赖中禁止出现 Electron UI 创建 API。
 *
 * P6 组 3.6 追加：任务入口及其传递依赖不得按「当前运行时是什么」分叉
 * （`process.versions.deno/bun/electron`、`typeof Deno/Bun`）——运行时差异只允许
 * 出现在 daemon 的派生方 `resolveRuntimeSync`。
 *
 * 用法：
 *   node scripts/verify-p5-worker-clean.mjs          # 检查全部 worker
 *   node scripts/verify-p5-worker-clean.mjs --strict # 严格模式：连 app.whenReady / app.dock 也禁止（P6 纯 Node 化时开）
 *
 * 退出码：0 = 通过；1 = 发现违规；2 = 脚本本身有异常
 *
 * 原理：
 *   1. DFS 递归收集 4 个 worker 入口的**项目内**传递依赖（跳过 node_modules 和 @geekgeekrun 外部包）
 *   2. 对每个文件检查黑名单 Electron API（dialog / BrowserWindow / ipcMain 等 UI 创建类）
 *   3. 入口文件本身的 app import 暂时放行（仅允许 whenReady + dock），传递依赖一律禁
 *
 * ⚠️ 检查面的边界（不要高估它）：
 *   本脚本的起点是 4 个 **flow 模块**，不是 worker 的**真实进程入口**。
 *   进程入口是 `packages/ui/src/main/index.ts`——它第 8 行就 `import { app } from 'electron'`，
 *   并由 electron-vite 打成 Electron 主进程包，靠 `--mode=xxx` 分发到各 flow。
 *   所以本脚本通过 ≠「worker 能用裸 node 跑起来」，只等于
 *   **「flow 层没有把 Electron UI 子系统拖进来」**。
 *   P6 的 runtime 可插拔要真正兑现（用 node / bun 跑 worker），
 *   前提是把进程入口也从 Electron 解耦，那不在本脚本的检查范围内。
 */
import ts from 'typescript'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// —— 参数 ——
const strict = process.argv.includes('--strict')

// —— Worker 入口（相对于 ROOT）——
const WORKER_ENTRIES = [
  'packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts',
  'packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts',
  'packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts',
  'packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts'
]

// —— 黑名单：Electron UI 创建类 API ——
// 这些 API 让 worker 依赖 UI 子系统，应通过 daemon 的 ui-requests 链路
const BLACKLIST_ELECTRON_IMPORTS = new Set([
  'dialog',          // 弹窗 → requestMessageBox
  'BrowserWindow',   // 主窗 → 独立 --mode 进程
  'BrowserView',     // 子视图
  'Menu',            // 菜单
  'Tray',            // 托盘
  'shell',           // 桌面交互
  'Notification',    // 通知
  'ipcMain',         // IPC（worker 不建主窗，不需要注册 handler）
  'ipcRenderer',     // 渲染进程 IPC
  'webContents',     // 渲染内容
  'session',         // 会话
  'nativeTheme',     // 主题
  'desktopCapturer', // 屏幕捕获
  'screen'           // 显示器
])

// —— 入口文件允许的 app 用法（宽松模式）——
const ALLOWED_APP_METHODS = new Set(['whenReady', 'dock'])

// —— 依赖图收集 ——
const visitedFiles = new Set()
const projectFiles = [] // { abs, rel, isEntry }

function resolveImport(fromFile, importSpec) {
  const fromDir = path.dirname(fromFile)
  // 相对路径 → 逐个试后缀
  if (importSpec.startsWith('.')) {
    const candidates = [
      path.resolve(fromDir, importSpec),
      path.resolve(fromDir, importSpec + '.ts'),
      path.resolve(fromDir, importSpec + '.tsx'),
      path.resolve(fromDir, importSpec + '.mts'),
      path.resolve(fromDir, importSpec + '.js'),
      path.resolve(fromDir, importSpec + '.mjs'),
      path.resolve(fromDir, importSpec + '.cjs'),
      path.resolve(fromDir, importSpec + '/index.ts'),
      path.resolve(fromDir, importSpec + '/index.tsx'),
      path.resolve(fromDir, importSpec + '/index.js'),
      path.resolve(fromDir, importSpec + '/index.mjs'),
      path.resolve(fromDir, importSpec + '/index.mts')
    ]
    for (const c of candidates) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c
    return null
  }
  // @geekgeekrun/xxx → workspace 包，尝试 src/index.ts
  if (importSpec.startsWith('@geekgeekrun/')) {
    const pkgName = importSpec.replace('@geekgeekrun/', '')
    // 可能是带子路径：@geekgeekrun/core/utils → packages/core/src/utils
    const parts = pkgName.split('/')
    const pkgDir = path.join(ROOT, 'packages', parts[0])
    if (fs.existsSync(pkgDir)) {
      const subPath = parts.slice(1).join('/')
      const candidates = [
        subPath ? path.join(pkgDir, 'src', subPath + '.ts') : path.join(pkgDir, 'src/index.ts'),
        subPath ? path.join(pkgDir, 'src', subPath, 'index.ts') : path.join(pkgDir, 'src', 'index.ts'),
        subPath ? path.join(pkgDir, 'dist', subPath + '.js') : path.join(pkgDir, 'dist/index.js'),
      ]
      for (const c of candidates) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c
    }
    return null
  }
  return null // node_modules / 外部包，跳过
}

function collectDeps(fileAbs, isEntry) {
  if (visitedFiles.has(fileAbs)) return
  if (!fs.existsSync(fileAbs)) return
  const ext = path.extname(fileAbs)
  if (!['.ts', '.tsx', '.mts', '.js', '.mjs', '.cjs'].includes(ext)) return

  visitedFiles.add(fileAbs)
  const rel = path.relative(ROOT, fileAbs).replace(/\\/g, '/')
  projectFiles.push({ abs: fileAbs, rel, isEntry })

  const src = fs.readFileSync(fileAbs, 'utf-8')
  const sf = ts.createSourceFile(fileAbs, src, ts.ScriptTarget.Latest, true)

  function walkNode(node) {
    // import { X } from 'mod'
    if (ts.isImportDeclaration(node)) {
      const mod = node.moduleSpecifier.text
      const resolved = resolveImport(fileAbs, mod)
      if (resolved) collectDeps(resolved, false)
    }
    // import('mod') 动态
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'import') {
      const arg = node.arguments[0]
      if (arg && ts.isStringLiteral(arg)) {
        const resolved = resolveImport(fileAbs, arg.text)
        if (resolved) collectDeps(resolved, false)
      }
    }
    // require('mod')
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
      const arg = node.arguments[0]
      if (arg && ts.isStringLiteral(arg)) {
        const resolved = resolveImport(fileAbs, arg.text)
        if (resolved) collectDeps(resolved, false)
      }
    }
    ts.forEachChild(node, walkNode)
  }
  walkNode(sf)
}

// —— 违规收集 ——
const violations = []

function checkFile(fileInfo) {
  const src = fs.readFileSync(fileInfo.abs, 'utf-8')
  const sf = ts.createSourceFile(fileInfo.abs, src, ts.ScriptTarget.Latest, true)
  const allowedSet = fileInfo.isEntry ? ALLOWED_APP_METHODS : null

  function checkNode(node) {
    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1

    // 1. from 'electron' 导入检查
    if (ts.isImportDeclaration(node)) {
      const mod = node.moduleSpecifier.text
      if (mod === 'electron') {
        const named = node.importClause?.namedBindings?.elements?.map(e => e.name.text) || []
        const defaultName = node.importClause?.name?.text
        const all = [...(defaultName ? [defaultName] : []), ...named]

        if (strict) {
          violations.push({ file: fileInfo.rel, line, type: 'STRICT_ELECTRON_IMPORT', detail: all.join(', ') })
        } else if (fileInfo.isEntry) {
          const forbidden = all.filter(n => n !== 'app')
          if (forbidden.length > 0) {
            violations.push({ file: fileInfo.rel, line, type: 'ENTRY_ELECTRON_UI_IMPORT', detail: forbidden.join(', ') })
          }
        } else {
          violations.push({ file: fileInfo.rel, line, type: 'TRANSITIVE_ELECTRON_IMPORT', detail: all.join(', ') })
        }
      }
    }

    // 2. 入口文件：app.xxx() 用法检查——只允许 whenReady + dock
    if (fileInfo.isEntry && ts.isPropertyAccessExpression(node)) {
      if (ts.isIdentifier(node.expression) && node.expression.text === 'app') {
        const method = node.name.text
        if (!ALLOWED_APP_METHODS.has(method)) {
          violations.push({ file: fileInfo.rel, line, type: 'ENTRY_APP_METHOD_NOT_ALLOWED', detail: `app.${method}` })
        }
      }
    }

    // 3. 跨文件 AST 检查：黑名单 API 调用（覆盖 import 里没检测到的——比如默认导入后调用）
    if (ts.isPropertyAccessExpression(node)) {
      // app.exit / app.quit
      if (ts.isIdentifier(node.expression) && node.expression.text === 'app') {
        if (['exit', 'quit', 'relaunch'].includes(node.name.text)) {
          violations.push({ file: fileInfo.rel, line, type: 'BLACKLIST_CALL', detail: `app.${node.name.text}()` })
        }
        // app.on('window-all-closed', ...) 也要拦
      }
      // dialog.show*
      if (ts.isIdentifier(node.expression) && node.expression.text === 'dialog') {
        violations.push({ file: fileInfo.rel, line, type: 'BLACKLIST_CALL', detail: `dialog.${node.name.text}()` })
      }
      // ipcMain.handle/on/removeHandler/removeListener
      if (ts.isIdentifier(node.expression) && node.expression.text === 'ipcMain') {
        violations.push({ file: fileInfo.rel, line, type: 'BLACKLIST_CALL', detail: `ipcMain.${node.name.text}()` })
      }
      // Menu.buildFromTemplate / Menu.create
      if (ts.isIdentifier(node.expression) && node.expression.text === 'Menu') {
        violations.push({ file: fileInfo.rel, line, type: 'BLACKLIST_CALL', detail: `Menu.${node.name.text}()` })
      }
    }

    // 4. new BrowserWindow / new BrowserView / new Tray
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
      if (['BrowserWindow', 'BrowserView', 'Tray', 'Notification'].includes(node.expression.text)) {
        violations.push({ file: fileInfo.rel, line, type: 'BLACKLIST_NEW', detail: `new ${node.expression.text}()` })
      }
    }

    // 5. P6 3.6：任务代码不得按「当前运行时是什么」分叉。
    //    运行时差异只允许出现在 daemon 的派生方（resolveRuntimeSync），
    //    任务入口保持单一形态，才能让换运行时只影响 spawn 参数。
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'process' &&
      node.expression.name.text === 'versions' &&
      ['electron', 'node', 'bun', 'deno'].includes(node.name.text)
    ) {
      violations.push({
        file: fileInfo.rel,
        line,
        type: 'RUNTIME_BRANCH',
        detail: `process.versions.${node.name.text}`
      })
    }
    if (
      ts.isTypeOfExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ['Deno', 'Bun'].includes(node.expression.text)
    ) {
      violations.push({
        file: fileInfo.rel,
        line,
        type: 'RUNTIME_BRANCH',
        detail: `typeof ${node.expression.text}`
      })
    }

    ts.forEachChild(node, checkNode)
  }
  checkNode(sf)
}

// —— 主流程 ——
console.log(`\n🔍 P5 组 6.1 静态断言${strict ? '（严格模式）' : '（宽松模式）'} + P6 3.6 运行时分支检查`)
console.log(`Worker 入口数: ${WORKER_ENTRIES.length}`)
console.log(``)

for (const entry of WORKER_ENTRIES) {
  const abs = path.resolve(ROOT, entry)
  if (!fs.existsSync(abs)) {
    console.error(`❌ 入口不存在: ${entry}`)
    process.exit(2)
  }
  console.log(`📂 ${path.basename(path.dirname(entry))}/${path.basename(entry)}`)
  collectDeps(abs, true)
}

console.log(`\n收集到 ${projectFiles.length} 个项目内文件（跳过 node_modules / 外部包）`)
console.log(``)

for (const f of projectFiles) checkFile(f)

if (violations.length === 0) {
  console.log('✅ 全部通过——worker 传递依赖干净')
  if (strict) console.log('   （严格模式：无任何 from "electron"）')
  else console.log('   （宽松模式：入口仅允许 app.whenReady + app.dock，传递依赖禁全部 UI API）')
  process.exit(0)
}

// 按文件分组输出
console.log(`❌ 发现 ${violations.length} 处违规：\n`)
const byFile = new Map()
for (const v of violations) {
  const key = `${v.file}:${v.line}`
  if (!byFile.has(key)) byFile.set(key, [])
  byFile.get(key).push(v)
}
for (const [key, vs] of byFile) {
  console.log(`  ${key}`)
  for (const v of vs) {
    console.log(`    [${v.type}] ${v.detail}`)
  }
}
console.log(``)
console.log('修复建议：')
console.log('  dialog.showMessageBox → requestMessageBox (daemon /api/ui-requests)')
console.log('  BrowserWindow 就地建窗 → requestBrowserAssistant / requestCookieAssistant')
console.log('  app.exit / app.quit → process.exit')
console.log('  ipcMain.handle / .on → 主窗口的 OPEN_SETTING_WINDOW/ipc/index.ts')
console.log(`\n退出码: 1`)
process.exit(1)
