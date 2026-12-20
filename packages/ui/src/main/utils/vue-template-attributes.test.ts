import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { parse as parseSfc } from '@vue/compiler-sfc'
import { parse as parseTemplate } from '@vue/compiler-dom'

/**
 * 防回归：扫描所有 Vue 模板的裸属性名。
 *
 * Vue 对模板里的裸属性会原样 `setAttribute`，而 HTML 属性名不允许包含
 * `#`、`%`、引号、斜杠、等号、尖括号或空白。UnoCSS 工具类必须写在 class 里：
 *   错误：<div color-#999> / <el-select w100%>
 *   正确：<div class="color-#999"> / <el-select class="w100%">
 * 这类错误编译期不报，只有 Electron 真实渲染时才会白屏，所以用静态扫描兜底。
 */
function findVueFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) return findVueFiles(fullPath)
    return entry.name.endsWith('.vue') ? [fullPath] : []
  })
}

interface BadAttribute {
  file: string
  tag: string
  name: string
}

function collectBadAttributes(node: any, file: string, result: BadAttribute[]) {
  if (!node) return
  if (node.type === 1) {
    for (const prop of node.props ?? []) {
      // 6 = NodeTypes.ATTRIBUTE；指令属性（v-if/:foo/@click）有自己的类型
      if (prop.type === 6 && /[#%'"<>/=\s]/.test(prop.name)) {
        result.push({ file, tag: node.tag, name: prop.name })
      }
    }
  }
  for (const child of node.children ?? []) collectBadAttributes(child, file, result)
  for (const branch of node.branches ?? []) collectBadAttributes(branch, file, result)
}

describe('Vue 模板裸属性名', () => {
  it('所有模板都没有 #/% 等非法属性名', () => {
    const root = path.resolve(process.cwd(), 'packages/ui/src')
    const bad: BadAttribute[] = []
    for (const file of findVueFiles(root)) {
      const source = fs.readFileSync(file, 'utf-8')
      const { descriptor } = parseSfc(source, { filename: file })
      if (!descriptor.template) continue
      collectBadAttributes(
        parseTemplate(descriptor.template.content, { comments: true }),
        path.relative(root, file),
        bad
      )
    }
    expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
  })
})
