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

/**
 * 源文件在仓库里存的是 LF，但 Windows 检出（core.autocrlf=true）后是 CRLF。
 * 生成结果必须与平台无关：先归一成 LF 再内嵌，否则在 Windows 上重新生成会
 * 产出 CRLF 版本，换到 Linux/CI 又对不上。运行期把内容写到用户目录不受影响。
 */
function readSkillSource(name) {
  return fs
    .readFileSync(path.join(skillsDir, name, 'SKILL.md'), 'utf8')
    .replace(/\r\n/g, '\n')
}

export function buildContent() {
  const entries = skillNames().map((name) => {
    const content = readSkillSource(name)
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
  // 已提交的文件在 Windows 检出后自身也是 CRLF，比较前同样归一到 LF，
  // 只校验内容是否过期，不把平台换行当成差异。
  const actual = fs.existsSync(outFile)
    ? fs.readFileSync(outFile, 'utf8').replace(/\r\n/g, '\n')
    : ''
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
