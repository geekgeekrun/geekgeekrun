#!/usr/bin/env node
/**
 * 静态模块解析校验 —— 拦「删了文件、漏了消费方」这一类。
 *
 * 由来：`1439ff0` 删除 `utils/puppeteer/` 时判断「零消费方」，漏掉了
 * `packages/geek-auto-start-chat-with-boss/index.mjs` 这个仍在用 Puppeteer 的消费方。
 * 结果是 UI 构建直接断（rollup 解析不到），而当时构建已被另一处语法错误挡住，
 * 于是这个问题在仓库里躺了很久没人发现。人工 grep 判断「没人用了」不可靠，
 * 这件事必须由机器每次都做一遍。
 *
 * 用法：
 *   node scripts/verify-module-resolution.mjs           # 全量
 *   node scripts/verify-module-resolution.mjs --verbose # 打印每个被检查的说明符
 *
 * 退出码：0 = 全部可解析；1 = 存在解析不到的引用；2 = 脚本自身异常
 *
 * ——检查范围与边界（刻意画小，宁可漏报不误报）——
 *   ✅ 相对路径引用（./ ../）
 *   ✅ workspace 内部引用（@geekgeekrun/*）
 *   ❌ 外部 npm 包：那是 pnpm 与 lockfile 的职责，在这里重做一遍只会误报
 *   ❌ 构建工具别名（@renderer/* 等）：由 vite/tsconfig 各自解析，规则不在本脚本手里
 *
 * ——为什么不是「逐个 await import()」——
 *   那样会误报：`@geekgeekrun/sqlite-plugin/dist/entity/ChatStartupLog` 这类
 *   **无扩展名**说明符在 Node ESM 下解析失败，但它走的是 vite/rollup 打包，
 *   而打包器会做扩展名补全。所以这里按「打包器的规则」做静态检查，
 *   而不是按 Node ESM 的严格规则做运行时检查。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const VERBOSE = process.argv.includes('--verbose')

const SOURCE_EXT = new Set(['.mjs', '.js', '.mts', '.ts', '.cjs'])
const SKIP_DIR = new Set(['node_modules', 'dist', 'out', '.git', 'build', 'resources', 'coverage'])
/** 打包器的扩展名补全顺序 */
const EXT_CANDIDATES = ['', '.mjs', '.js', '.mts', '.ts', '.cjs', '.json', '.d.mts', '.d.ts']

/**
 * TypeScript 的 ESM 写法：说明符里写 `.js`，实际文件是 `.ts`。
 * daemon / mcp-server / sqlite-plugin 全仓都是这个写法，必须照它解析，
 * 否则会把 150 多个正常引用误报成断链。
 */
const TS_EXT_REWRITE = new Map([
  ['.js', ['.ts', '.tsx', '.js']],
  ['.mjs', ['.mts', '.mjs']],
  ['.cjs', ['.cts', '.cjs']]
])

/** packages/<dir> 的 package.json name -> 目录 */
function readWorkspacePackages() {
  const map = new Map()
  const base = path.join(ROOT, 'packages')
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const pj = path.join(base, entry.name, 'package.json')
    if (!fs.existsSync(pj)) continue
    try {
      const { name } = JSON.parse(fs.readFileSync(pj, 'utf-8'))
      if (name) map.set(name, path.join(base, entry.name))
    } catch {
      // package.json 坏了不是本脚本的职责，交给别的环节
    }
  }
  return map
}

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_DIR.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      yield* walk(full)
    } else if (SOURCE_EXT.has(path.extname(entry.name))) {
      yield full
    }
  }
}

/** 抽取 import/export-from 与 import() 里的**字面量**说明符 */
function extractSpecifiers(src) {
  const out = new Set()
  const patterns = [
    /(?:^|[\s;}])(?:import|export)\s[^'"();]*?from\s*['"]([^'"]+)['"]/g,
    /(?:^|[\s;}])import\s*['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g
  ]
  for (const re of patterns) {
    let m
    while ((m = re.exec(src)) !== null) out.add(m[1])
  }
  return out
}

/**
 * Vite 的资源查询后缀（`?raw` / `?url` / `?inline` ...）只影响构建器如何导入，
 * 不改变磁盘上的文件路径。校验解析时去掉它，报告里仍保留原说明符。
 */
const stripViteQuery = (spec) => spec.replace(/\?.*$/, '')

const isFile = (p) => fs.existsSync(p) && fs.statSync(p).isFile()

/** 按打包器 + TypeScript 的规则试探一个绝对路径（含扩展名补全、.js→.ts 改写与 /index.*） */
function resolveFileish(absNoExt) {
  // TS ESM：`./foo.js` 实际可能是 `./foo.ts`
  const ext = path.extname(absNoExt)
  const rewrites = TS_EXT_REWRITE.get(ext)
  if (rewrites) {
    const stem = absNoExt.slice(0, -ext.length)
    for (const alt of rewrites) {
      if (isFile(stem + alt)) return stem + alt
    }
  }
  for (const e of EXT_CANDIDATES) {
    const p = absNoExt + e
    if (isFile(p)) return p
  }
  for (const e of EXT_CANDIDATES.slice(1)) {
    const p = path.join(absNoExt, 'index' + e)
    if (isFile(p)) return p
  }
  return null
}

const workspace = readWorkspacePackages()
const failures = []
let checked = 0

for (const file of walk(path.join(ROOT, 'packages'))) {
  const base = path.basename(file)
  if (/\.(test|spec)\.[cm]?[jt]s$/.test(base)) continue
  const src = fs.readFileSync(file, 'utf-8')

  for (const spec of extractSpecifiers(src)) {
    let target = null
    const specToResolve = stripViteQuery(spec)

    if (specToResolve.startsWith('.')) {
      target = path.resolve(path.dirname(file), specToResolve)
    } else if (specToResolve.startsWith('@geekgeekrun/')) {
      const [scope, name, ...rest] = specToResolve.split('/')
      const pkgDir = workspace.get(`${scope}/${name}`)
      if (!pkgDir) {
        failures.push({ file, spec, why: `workspace 里没有名为 ${scope}/${name} 的包` })
        continue
      }
      if (rest.length === 0) continue // 裸包名：交给 package.json 的 main/exports，不在此处判定
      target = path.join(pkgDir, ...rest)
    } else {
      continue // 外部 npm 包 / 别名：不在检查范围
    }

    checked += 1
    let resolved = resolveFileish(target)

    // dist/ 产物可能尚未构建：回退到对应的 src/ 源文件再试一次
    if (!resolved && target.includes(`${path.sep}dist${path.sep}`)) {
      resolved = resolveFileish(target.replace(`${path.sep}dist${path.sep}`, `${path.sep}src${path.sep}`))
    }

    if (!resolved) {
      failures.push({ file, spec, why: '找不到对应文件（已试扩展名补全与 /index.*）' })
    } else if (VERBOSE) {
      console.log(`  ok  ${path.relative(ROOT, file)}  ->  ${spec}`)
    }
  }
}

console.log('')
console.log('🔍 静态模块解析校验')
console.log(`   检查了 ${checked} 个内部引用（相对路径 + @geekgeekrun/*）`)

if (failures.length === 0) {
  console.log('')
  console.log('✅ 全部可解析')
  process.exit(0)
}

console.log('')
console.log(`❌ ${failures.length} 个引用解析不到：`)
for (const f of failures) {
  console.log('')
  console.log(`   ${path.relative(ROOT, f.file)}`)
  console.log(`     -> ${f.spec}`)
  console.log(`        ${f.why}`)
}
console.log('')
process.exit(1)
