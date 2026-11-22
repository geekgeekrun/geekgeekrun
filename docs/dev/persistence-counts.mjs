#!/usr/bin/env node
/**
 * 只读落库计数快照，用于真实 BOSS 运行前后对照。
 *
 * 用法：
 *   node docs/dev/persistence-counts.mjs
 *   ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/electron.exe docs/dev/persistence-counts.mjs
 *
 * 数据库默认为 $GEEKGEEKRUN_HOME/storage/public.db（缺省 ~/.geekgeekrun/storage/public.db）。
 * 只读打开，不会写入；输出 JSON，便于和运行前快照逐表对比。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const TABLES = [
  'boss_info',
  'company_info',
  'job_info',
  'boss_info_change_log',
  'company_info_change_log',
  'job_info_change_log',
  'chat_startup_log',
  'mark_as_not_suit_log',
  'chat_message_record',
  'llm_model_usage_record',
  'job_hire_status_record',
  'ai_match_record',
  'auto_start_chat_run_record',
  'filter_condition_snapshot'
]

const home = process.env.GEEKGEEKRUN_HOME?.trim() || path.join(os.homedir(), '.geekgeekrun')
const dbPath = path.join(home, 'storage', 'public.db')

if (!fs.existsSync(dbPath)) {
  console.error(`数据库不存在：${dbPath}`)
  process.exit(1)
}

const db = new Database(dbPath, { readonly: true, fileMustExist: true })
const counts = {}
for (const table of TABLES) {
  try {
    counts[table] = Number(
      db.prepare(`SELECT COUNT(1) AS n FROM "${table}"`).get().n
    )
  } catch (err) {
    counts[table] = { error: err instanceof Error ? err.message : String(err) }
  }
}
db.close()

console.log(
  JSON.stringify(
    {
      takenAt: new Date().toISOString(),
      dbPath,
      counts
    },
    null,
    2
  )
)
