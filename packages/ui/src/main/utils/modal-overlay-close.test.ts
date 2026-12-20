import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { parse as parseSfc } from '@vue/compiler-sfc'
import { parse as parseTemplate } from '@vue/compiler-dom'

/**
 * 防回归：所有模态框都必须禁止「点击遮罩关闭」与「按 Esc 关闭」。
 *
 * 用户常在对话框里填写或确认内容，点到遮罩或顺手按 Esc 就关闭会静默丢数据。
 * Element Plus 的 `el-dialog` / `el-drawer` 默认 `close-on-click-modal` 与
 * `close-on-press-escape` 都是 true，`ElMessageBox` 的两个同名选项同样默认 true。
 * 只有明确需要快捷关闭的场景才允许打开；这条规则只靠约定容易漏，用静态扫描兜底。
 */
const MODAL_TAGS = new Set(['el-dialog', 'ElDialog', 'el-drawer', 'ElDrawer'])
const REQUIRED_BOUND_PROPS = ['close-on-click-modal', 'close-on-press-escape']

function findSourceFiles(dir: string, extensions: string[]): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) return findSourceFiles(fullPath, extensions)
    if (entry.name.includes('.test.') || entry.name.endsWith('.d.ts')) return []
    return extensions.some((ext) => entry.name.endsWith(ext)) ? [fullPath] : []
  })
}

interface MissingProp {
  file: string
  tag: string
  line: number
  missing: string[]
}

function isBoundFalse(prop: any, name: string) {
  // 7 = NodeTypes.DIRECTIVE（:close-on-click-modal="false"）
  if (prop.type === 7 && prop.name === 'bind' && prop.arg?.content === name) {
    return prop.exp?.content === 'false'
  }
  // 6 = NodeTypes.ATTRIBUTE（close-on-click-modal="false"）
  if (prop.type === 6 && prop.name === name) {
    return prop.value?.content === 'false'
  }
  return false
}

interface MessageBoxCoverage {
  file: string
  calls: number
  closeOnClickModal: number
  closeOnPressEscape: number
}

function collectMissing(node: any, file: string, result: MissingProp[]) {
  if (!node) return
  if (node.type === 1 && MODAL_TAGS.has(node.tag)) {
    const missing = REQUIRED_BOUND_PROPS.filter(
      (name) => !(node.props ?? []).some((prop: any) => isBoundFalse(prop, name))
    )
    if (missing.length) {
      result.push({ file, tag: node.tag, line: node.loc?.start?.line ?? 0, missing })
    }
  }
  for (const child of node.children ?? []) collectMissing(child, file, result)
  for (const branch of node.branches ?? []) collectMissing(branch, file, result)
}

describe('模态框禁止点击遮罩 / 按 Esc 关闭', () => {
  it('每个 el-dialog / el-drawer 都显式关闭遮罩点击与 Esc 关闭', () => {
    const root = path.resolve(process.cwd(), 'packages/ui/src')
    const missing: MissingProp[] = []
    for (const file of findSourceFiles(root, ['.vue'])) {
      const source = fs.readFileSync(file, 'utf-8')
      const { descriptor } = parseSfc(source, { filename: file })
      if (!descriptor.template) continue
      collectMissing(
        parseTemplate(descriptor.template.content, { comments: true }),
        path.relative(root, file),
        missing
      )
    }
    expect(missing, JSON.stringify(missing, null, 2)).toEqual([])
  })

  it('每个 ElMessageBox.confirm 都关闭遮罩点击与 Esc 关闭', () => {
    const root = path.resolve(process.cwd(), 'packages/ui/src')
    const bad: MessageBoxCoverage[] = []
    for (const file of findSourceFiles(root, ['.vue', '.ts'])) {
      const source = fs.readFileSync(file, 'utf-8')
      const calls = source.match(/ElMessageBox\.confirm\(/g)?.length ?? 0
      if (!calls) continue
      const closeOnClickModal = source.match(/closeOnClickModal:\s*false/g)?.length ?? 0
      const closeOnPressEscape = source.match(/closeOnPressEscape:\s*false/g)?.length ?? 0
      if (closeOnClickModal < calls || closeOnPressEscape < calls) {
        bad.push({
          file: path.relative(root, file),
          calls,
          closeOnClickModal,
          closeOnPressEscape
        })
      }
    }
    expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
  })
})
