import path from 'node:path'
import type { DataSource } from 'typeorm'
import { initDb } from '@geekgeekrun/sqlite-plugin'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

/**
 * 守护进程侧的数据库连接。
 *
 * 这里第一次打破了 P1 立下的「守护进程不依赖原生模块」——`better-sqlite3` 非
 * N-API，Electron 与 Node 需要各自 ABI 的二进制（见 `CLAUDE.md`）。这是本阶段
 * 有意为之的取舍：把界面的读路径收归守护进程，是让 UI 能搬进浏览器的前提。
 *
 * **懒加载**：只有真正有人查数据时才打开库。守护进程被拉起后可能一次数据都没人查
 * （比如只是跑任务），此时不该白白持有一个连接、也不该在启动路径上多一次可能失败
 * 的 I/O。
 */

let dataSourcePromise: Promise<DataSource> | null = null

export function getPublicDbFilePath(): string {
  // 与 runtime-file-utils.mjs 同一套目录约定（<运行时目录>/storage/public.db），
  // 但不引入那个模块——它有模块级副作用，且会把一堆默认配置模板拖进来。
  return path.join(getRuntimeFolderPath(), 'storage', 'public.db')
}

export async function getDataSource(): Promise<DataSource> {
  if (!dataSourcePromise) {
    dataSourcePromise = (async () => {
      const dataSource = (await initDb(getPublicDbFilePath())) as DataSource
      // WAL：让「一个写入方 + 多个读取方」并发而不相互阻塞。
      //
      // 本阶段之后，界面的读与那一处写归守护进程，而**尚未迁移的任务进程仍直接
      // 打开该文件写入**（它们经插件 hook 被动落库，改造会牵动 hook 契约与命令行
      // 链路）。这是一个有明确终点的中间态，收敛在 P8。
      await dataSource.query('PRAGMA journal_mode = WAL;')
      return dataSource
    })()
    dataSourcePromise.catch(() => {
      // 失败不缓存，下次查询可以重试
      dataSourcePromise = null
    })
  }
  return dataSourcePromise
}

/** 仅测试用：换一个库文件并重置连接 */
export function resetDataSourceForTest(): void {
  dataSourcePromise = null
}
