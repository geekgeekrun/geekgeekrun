import path from 'node:path'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

/**
 * 守护进程侧的数据库连接。
 *
 * 守护进程 SHALL 是数据库文件的**唯一打开方**（P9 sqlite-plugin 端点化后达成）。
 * `better-sqlite3` 非 N-API，Electron 与 Node 需要各自 ABI 的二进制——这是架构级取舍：
 * 把持久化收归守护进程，是 UI 能搬进浏览器、worker 能彻底去原生依赖的前提。
 *
 * **懒加载**：只有真正有人查数据或落库时才打开库。守护进程被拉起后可能一次数据
 * 都没人碰（比如只是跑纯自动化任务），此时不该白白持有一个连接、也不该在启动
 * 路径上多一次可能失败的 I/O。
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
