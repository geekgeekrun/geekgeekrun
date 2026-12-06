/**
 * 守护进程启动路径不得依赖 Electron 主进程 API。
 *
 * 守护进程现在以 `ELECTRON_RUN_AS_NODE=1` 启动，进程里没有 `app` / `dialog` /
 * `ipcMain` 等 API；`require('electron')` 在 Node 模式下只会拿到一个路径字符串
 * （CJS）或空对象（ESM）。这条断言把「daemon 包不 import electron」固定下来，
 * 避免将来有人为了取版本号或路径把 Electron 依赖重新引进来。
 *
 * 只检查 import / 动态 import / require 三种形式；`process.versions.electron`
 * 这类能力探测不算依赖（RUN_AS_NODE 下它仍为真）。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const srcDir = path.dirname(fileURLToPath(import.meta.url))

function collectTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      collectTsFiles(abs, out)
    } else if (
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.d.ts')
    ) {
      out.push(abs)
    }
  }
  return out
}

function importsElectron(file: string): boolean {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true
  )
  let found = false
  const visit = (node: ts.Node): void => {
    if (found) return
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === 'electron'
    ) {
      found = true
      return
    }
    if (
      ts.isCallExpression(node) &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === 'electron'
    ) {
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require'
      if (isDynamicImport || isRequire) {
        found = true
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe('守护进程启动路径不依赖 Electron', () => {
  it('daemon/src 下没有 import / require("electron")', () => {
    const offenders = collectTsFiles(srcDir)
      .filter((file) => importsElectron(file))
      .map((file) => path.relative(srcDir, file))

    expect(offenders).toEqual([])
  })
})
