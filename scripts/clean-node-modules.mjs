// 清理项目中所有 node_modules。
//   - Linux / macOS：直接 `rm -rf` 删除（快）。
//   - Windows：Windows 删大量小文件很慢，故 `clean` 不直接删，而是把每个 node_modules
//     **移动**到 `<repoRoot>/.trash/`（rename，瞬时完成，命令立即返回）。同名会自动加
//     唯一后缀避免冲突。想真正回收磁盘时再单独跑 `pnpm run clean:trash`（较慢，可放着慢慢删）。
//     `.trash` 已加入 .gitignore。
//
// 用法：
//   pnpm run clean                 # 清理所有 node_modules（win: 移入 .trash）
//   pnpm run clean -- --dry-run    # 只打印将要清理的目录，不动手
//   pnpm run clean:trash           # 删除 .trash（回收磁盘；win 下较慢）
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
import childProcess from 'node:child_process'

const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..')
const isWindows = process.platform === 'win32'
const dryRun = process.argv.includes('--dry-run')
const purgeTrash = process.argv.includes('--purge-trash')
const trashDir = path.join(repoRoot, '.trash')
const rel = (p) => path.relative(repoRoot, p) || '.'

/** 递归删除一个目录（跨平台）。posix 用 rm -rf；windows 用 rmdir /s /q（慢但可靠）。 */
function removeDir(target) {
  if (isWindows) {
    return childProcess.spawnSync('cmd', ['/d', '/s', '/c', 'rmdir', '/s', '/q', target], { stdio: 'inherit' })
  }
  return childProcess.spawnSync('rm', ['-rf', target], { stdio: 'inherit' })
}

// ---- clean:trash：删除整个 .trash，回收磁盘 ----
if (purgeTrash) {
  if (!fs.existsSync(trashDir)) {
    console.log('.trash 不存在，无需清理。')
    process.exit(0)
  }
  console.log(`正在删除 ${rel(trashDir)}（Windows 下删大量小文件较慢，请耐心等待）...`)
  const result = removeDir(trashDir)
  if (result.status !== 0 && fs.existsSync(trashDir)) {
    console.error('删除 .trash 失败（可能有文件被占用）。')
    process.exit(result.status ?? 1)
  }
  console.log('.trash 已清理。')
  process.exit(0)
}

// 遍历时跳过这些目录（.git / 构建产物 / 回收站）；遇到 node_modules 记录后不再深入。
const SKIP_DIRS = new Set(['.git', '.trash', 'dist', 'out', 'coverage', 'test-results', 'playwright-report'])

/** 找出所有「顶层」node_modules 目录（不深入 node_modules 内部的嵌套依赖）。 */
function findNodeModules(dir, acc = []) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return acc
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (entry.name === 'node_modules') {
      acc.push(path.join(dir, entry.name))
      continue // 不深入，删/移顶层即可连带清掉内部所有嵌套 node_modules
    }
    if (SKIP_DIRS.has(entry.name)) continue
    findNodeModules(path.join(dir, entry.name), acc)
  }
  return acc
}

const targets = findNodeModules(repoRoot)
if (targets.length === 0) {
  console.log('未发现 node_modules，无需清理。')
  process.exit(0)
}

if (dryRun) {
  console.log(`[dry-run] 将清理以下 ${targets.length} 个 node_modules（${isWindows ? 'Windows: 移入 .trash' : 'rm -rf'}）：`)
  for (const target of targets) console.log('  - ' + rel(target))
  process.exit(0)
}

// ---- Linux / macOS：直接 rm -rf ----
if (!isWindows) {
  for (const target of targets) {
    const result = removeDir(target)
    if (result.status !== 0) {
      console.error(`删除失败：${rel(target)}`)
      process.exit(result.status ?? 1)
    }
    console.log(`已删除 ${rel(target)}`)
  }
  console.log(`\n完成：清理了 ${targets.length} 个 node_modules。`)
  process.exit(0)
}

// ---- Windows：移动到 .trash（瞬时），不在此阻塞删除 ----
fs.mkdirSync(trashDir, { recursive: true })

let movedCount = 0
const failed = []
for (const target of targets) {
  // 唯一名：源相对路径 + 时间戳（同名冲突再追加计数），避免多次/多个 node_modules 撞名。
  const base = rel(target).replace(/[\\/]/g, '_')
  let dest = path.join(trashDir, `${base}-${Date.now()}`)
  let counter = 0
  while (fs.existsSync(dest)) {
    dest = path.join(trashDir, `${base}-${Date.now()}-${++counter}`)
  }
  try {
    fs.renameSync(target, dest)
    movedCount += 1
    console.log(`已移动 ${rel(target)} -> ${rel(dest)}`)
  } catch (error) {
    // rename 失败通常是有进程占用该目录（如正在运行的 dev / 编辑器索引）。
    failed.push(target)
    console.error(`移动失败（可能被占用）：${rel(target)} —— ${error.message}`)
  }
}

if (movedCount > 0) {
  console.log(`\n已把 ${movedCount} 个 node_modules 移入 ${rel(trashDir)}（命令已完成）。`)
  console.log('想回收磁盘时运行：pnpm run clean:trash（Windows 下删除较慢，可放后台慢慢删）。')
}
if (failed.length > 0) {
  console.error(`\n有 ${failed.length} 个未能移动（请关闭占用进程后重试）。`)
  process.exit(1)
}
