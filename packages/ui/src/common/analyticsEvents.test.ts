import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  ANALYTICS_SCENES,
  NEW_ANALYTICS_EVENTS,
  SEARCH_AUTHORING_ANALYTICS_EVENTS
} from './analyticsEvents'
import { normalizeOobeScreenSnapshot } from './oobe-analytics'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const specPath = path.join(
  repoRoot,
  'openspec/changes/archive/2026-12-20-add-feature-analytics/specs/analytics/spec.md'
)

describe('新增埋点事件常量', () => {
  it('全部为 snake_case、唯一，且数量与 spec 一致', () => {
    expect(NEW_ANALYTICS_EVENTS).toHaveLength(74)
    const set = new Set(NEW_ANALYTICS_EVENTS)
    expect(set.size).toBe(NEW_ANALYTICS_EVENTS.length)
    for (const name of NEW_ANALYTICS_EVENTS) {
      expect(name).toMatch(/^[a-z][a-z0-9_]*[a-z0-9]$/)
    }
  })

  it('常量清单与 OpenSpec 规范中的事件表一致', () => {
    const spec = fs.readFileSync(specPath, 'utf-8')
    const specEvents = new Set<string>()
    for (const line of spec.split('\n')) {
      if (!line.trim().startsWith('|')) continue
      const firstCell = line.split('|')[1] ?? ''
      for (const m of firstCell.matchAll(/`([a-z][a-z0-9_]*)`/g)) {
        specEvents.add(m[1])
      }
    }
    for (const name of NEW_ANALYTICS_EVENTS) {
      expect(specEvents.has(name), `${name} 应在 spec 事件表中`).toBe(true)
    }
  })

  it('scene 取值与 spec 约定一致', () => {
    expect(new Set(Object.values(ANALYTICS_SCENES))).toEqual(
      new Set([
        'oobe',
        'skill-installer',
        'filter-authoring',
        'prompt-wizard',
        'gascwb-config',
        'resume-editor',
        'bootstrap-splash'
      ])
    )
  })
})

describe('搜索条件创作埋点事件常量', () => {
  it('全部为 snake_case、唯一且不与既有新增事件重名', () => {
    const searchEvents = Object.values(SEARCH_AUTHORING_ANALYTICS_EVENTS)
    expect(new Set(searchEvents).size).toBe(searchEvents.length)
    for (const name of searchEvents) {
      expect(name).toMatch(/^[a-z][a-z0-9_]*[a-z0-9]$/)
      expect(NEW_ANALYTICS_EVENTS).not.toContain(name)
    }
    expect(searchEvents).toEqual(
      expect.arrayContaining([
        'filter_search_conditions_generate_requested',
        'filter_search_conditions_generate_blocked',
        'filter_search_conditions_generate_finished',
        'filter_search_conditions_generate_failed'
      ])
    )
  })
})

describe('OOBE 屏幕快照白名单', () => {
  it('只保留允许字段并丢弃未知/敏感内容', () => {
    expect(
      normalizeOobeScreenSnapshot({
        screen_key: 'filters.salary',
        step_key: 'filters',
        step_index: 6.8,
        sub_view: 'form',
        prompt: 'secret user content',
        extra: 1
      })
    ).toEqual({
      screen_key: 'filters.salary',
      step_key: 'filters',
      step_index: 6,
      sub_view: 'form'
    })
  })

  it('缺失 screen_key 时回落到 boot', () => {
    expect(normalizeOobeScreenSnapshot(null)).toEqual({ screen_key: 'boot' })
  })
})
