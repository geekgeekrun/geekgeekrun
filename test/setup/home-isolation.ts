/**
 * 单元测试运行时目录隔离。
 *
 * 产品代码通过 `os.homedir()` 定位 `~/.geekgeekrun`（Windows 读 USERPROFILE，
 * *nix 读 HOME），且 `runtime-file-utils.mjs` 在【模块加载期】即写该目录。
 * 本文件作为 setupFiles 在每个测试模块加载前执行，把 HOME/USERPROFILE 重定向
 * 到临时目录，避免污染用户真实 `~/.geekgeekrun`。
 *
 * 注：更强的保障由 vitest.config.ts 的 `test.env` 在 worker 启动时注入同名变量
 * 完成（早于本文件）；此处再兜底一次，并确保目录存在。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const TEST_HOME = path.join(os.tmpdir(), 'ggr-vitest-home')
fs.mkdirSync(TEST_HOME, { recursive: true })

process.env.USERPROFILE = TEST_HOME
process.env.HOME = TEST_HOME
