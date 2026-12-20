import { afterEach, describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import { FilterConditionSnapshot } from '../entities/FilterConditionSnapshot.js'
import {
  canonicalJson,
  conditionSnapshotId,
  saveFilterConditionSnapshot
} from './condition-snapshot.js'

let dataSource: DataSource | null = null

afterEach(async () => {
  await dataSource?.destroy()
  dataSource = null
})

describe('筛选条件快照', () => {
  it('对象键顺序不影响规范化结果', () => {
    expect(canonicalJson({ b: 2, a: 1 })).toBe(canonicalJson({ a: 1, b: 2 }))
    expect(canonicalJson({ b: 2, a: 1 })).toBe('{"a":1,"b":2}')
  })

  it('数组保持顺序；嵌套对象同样排序', () => {
    expect(canonicalJson({ list: [{ z: 1, a: 2 }] })).toBe('{"list":[{"a":2,"z":1}]}')
    expect(canonicalJson({ list: [2, 1] })).toBe('{"list":[2,1]}')
  })

  it('id 是 sha256 十六进制', () => {
    expect(conditionSnapshotId('{}')).toMatch(/^[0-9a-f]{64}$/)
  })

  it('相同内容只落一行，不同内容各一行', async () => {
    dataSource = await initDb(':memory:')

    const id1 = await saveFilterConditionSnapshot(dataSource, { b: 2, a: 1 })
    const id2 = await saveFilterConditionSnapshot(dataSource, { a: 1, b: 2 })
    const id3 = await saveFilterConditionSnapshot(dataSource, { a: 2, b: 1 })

    expect(id1).toBe(id2)
    expect(id1).not.toBe(id3)
    const repo = dataSource.getRepository(FilterConditionSnapshot)
    expect(await repo.count()).toBe(2)

    const saved = await repo.findOneBy({ id: id1 })
    expect(saved?.content).toBe('{"a":1,"b":2}')
    expect(saved?.createdAt).toBeInstanceOf(Date)
  })
})
