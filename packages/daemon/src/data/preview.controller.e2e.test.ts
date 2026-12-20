import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from '../app.module.js'
import { DaemonContext } from '../runtime/daemon-context.js'
import { getDataSource, resetDataSourceForTest } from './data-source.js'
import { JobInfoChangeLog } from '../entities/JobInfoChangeLog.js'

const TOKEN = 'preview-token'
let app: NestExpressApplication | null = null
let port = 0
let runtimeDir = ''

async function http(url: string, token = TOKEN) {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  })
  let json: any = null
  try {
    json = await res.json()
  } catch {
    // 空响应体
  }
  return { status: res.status, json }
}

beforeAll(async () => {
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-preview-'))
  process.env.GEEKGEEKRUN_HOME = runtimeDir
  resetDataSourceForTest()
  const ctx = new DaemonContext({ token: TOKEN, version: 'e2e-test' })
  app = await NestFactory.create<NestExpressApplication>(AppModule.register(ctx), { logger: false })
  await app.listen(0, '127.0.0.1')
  port = Number((await app.getUrl()).split(':').pop())
})

afterAll(async () => {
  const httpClose = app?.close()
  app = null
  const ds = await getDataSource().catch(() => null)
  await ds?.destroy().catch(() => {})
  resetDataSourceForTest()
  await httpClose
  await new Promise((resolve) => setTimeout(resolve, 300))
  fs.rmSync(runtimeDir, { recursive: true, force: true })
})

describe('预览职位快照端点', () => {
  it('缺少令牌时拒绝访问', async () => {
    const result = await http('/api/preview/job-snapshots', '')
    expect(result.status).toBe(401)
  })

  it('空库返回空集', async () => {
    const result = await http('/api/preview/job-snapshots')
    expect(result.status).toBe(200)
    expect(result.json.rows).toEqual([])
  })

  it('返回可用于构建预览的原始快照', async () => {
    const ds = await getDataSource()
    await ds.getRepository(JobInfoChangeLog).save({
      encryptJobId: 'job-1',
      updateTime: new Date(),
      dataAsJson: JSON.stringify({ encryptId: 'job-1', encryptUserId: 'boss-1' })
    })
    const result = await http('/api/preview/job-snapshots?limit=10')
    expect(result.status).toBe(200)
    expect(result.json.rows).toHaveLength(1)
    expect(JSON.parse(result.json.rows[0].jobJson).encryptId).toBe('job-1')
  })
})
