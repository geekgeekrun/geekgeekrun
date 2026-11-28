#!/usr/bin/env node
/**
 * 把仓库根 `skills/<name>/SKILL.md` 生成到
 * `packages/utils/skill-installer/bundled-content.mjs`。
 *
 * 为什么要生成：主进程、daemon、MCP 都复用 `@geekgeekrun/utils/skill-installer`。
 * UI 构建时 utils 会被打进 bundle，`import.meta.url` 指向 `out/main/index.js`，
 * 运行期按相对路径读 `assets/*.md` 在打包后必然失败；因此内容必须以普通 ESM
 * 字符串随代码一起被构建工具内联。源仍是 `skills/`，改完跑本脚本。
 *
 * 用法：node scripts/sync-skill-bundled-content.mjs [--check]
 *   --check 时不写文件，只校验生成结果与磁盘一致（CI/测试用）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const skillsDir = path.join(repoRoot, 'skills')
const outFile = path.join(
  repoRoot,
  'packages',
  'utils',
  'skill-installer',
  'bundled-content.mjs'
)

function skillNames() {
  return fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => fs.existsSync(path.join(skillsDir, name, 'SKILL.md')))
    .sort()
}

export function buildContent() {
  const entries = skillNames().map((name) => {
    const content = fs.readFileSync(path.join(skillsDir, name, 'SKILL.md'), 'utf8')
    return `  {\n    name: ${JSON.stringify(name)},\n    content: ${JSON.stringify(content)}\n  }`
  })
  return [
    '// 由 scripts/sync-skill-bundled-content.mjs 生成，请勿手改。',
    '// 源文件：skills/<name>/SKILL.md',
    'export const BUNDLED_SKILL_CONTENTS = Object.freeze([',
    entries.join(',\n'),
    '])',
    ''
  ].join('\n')
}

const expected = buildContent()

if (process.argv.includes('--check')) {
  const actual = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : ''
  if (actual !== expected) {
    console.error(
      'bundled-content.mjs 与 skills/ 不一致，请运行 node scripts/sync-skill-bundled-content.mjs'
    )
    process.exit(1)
  }
  console.log('bundled-content.mjs 与 skills/ 一致')
} else {
  fs.writeFileSync(outFile, expected, 'utf8')
  console.log(`已生成 ${path.relative(repoRoot, outFile)}`)
}
