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

const TOKEN = 'filter-library-token'
let app: NestExpressApplication | null = null
let port = 0
let runtimeDir = ''

async function http(method: string, url: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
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
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-filter-library-'))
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

describe('filter library HTTP 端点', () => {
  it('保存/查询/收藏/删除历史且不误删收藏', async () => {
    const saved = await http('POST', '/api/filter/history', {
      kind: 'prompt',
      content: '只看北京'
    })
    expect([200, 201]).toContain(saved.status)
    expect(saved.json.content).toBe('只看北京')

    const favorite = await http('POST', '/api/filter/favorite', {
      kind: 'prompt',
      content: '只看北京'
    })
    expect([200, 201]).toContain(favorite.status)

    const historyList = await http('GET', '/api/filter/history?kind=prompt')
    expect(historyList.status).toBe(200)
    expect(historyList.json).toHaveLength(1)

    const removed = await http('DELETE', `/api/filter/history/${saved.json.id}`)
    expect(removed.status).toBe(200)
    expect((await http('GET', '/api/filter/history?kind=prompt')).json).toHaveLength(0)
    expect((await http('GET', '/api/filter/favorite?kind=prompt')).json).toHaveLength(1)
  })

  it('正则内容按对象保存，非法 kind 返回 400', async () => {
    const saved = await http('POST', '/api/filter/favorite', {
      kind: 'regex',
      content: { expectCityList: ['上海'], expectJobNameRegExpStr: '前端' }
    })
    expect([200, 201]).toContain(saved.status)
    expect(saved.json.content).toEqual({
      expectCityList: ['上海'],
      expectJobNameRegExpStr: '前端'
    })
    expect((await http('GET', '/api/filter/favorite?kind=regex')).json).toHaveLength(1)

    const bad = await http('POST', '/api/filter/history', { kind: 'bad', content: 'x' })
    expect(bad.status).toBe(400)
  })
})
