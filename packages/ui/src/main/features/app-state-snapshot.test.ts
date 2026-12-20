import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const track = vi.hoisted(() => vi.fn())
const configState = vi.hoisted(() => ({
  boss: {
    expectCompanies: '公司A,公司B',
    expectJobNameRegExpStr: '前端',
    jobFilterMatchType: 'ai',
    expectSalaryTypeList: [1, 4],
    expectWorkExpList: ['3-5年'],
    expectCityList: ['北京', '上海'],
    markAsNotActiveSelectedTimeRange: 7,
    jobFilterUseResume: true,
    jobFilterListBatchSize: 20,
    isSageTimeEnabled: true,
    jobSourceList: [
      { type: 'expect', enabled: true },
      { type: 'search', enabled: false }
    ]
  } as Record<string, any>,
  llm: [
    {
      providerCompleteApiUrl: 'https://example.com/v1',
      providerApiSecret: 'test-provider-secret',
      model: 'm',
      enabled: true
    }
  ],
  dingtalk: { groupRobotAccessToken: '' }
}))
vi.mock('../utils/gtag', () => ({
  getUiAnalyticsClient: () => ({ enabled: true, track })
}))
vi.mock('./resumeEditor/library', () => ({
  readResumeFileSafe: () => [{ enabled: true }, { enabled: false }]
}))
vi.mock('./oobe/state', () => ({ isOobeComplete: () => true }))
vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs', () => ({
  readConfigFile: (name: string) => {
    if (name === 'boss.json') return configState.boss
    if (name === 'llm.json') return configState.llm
    if (name === 'dingtalk.json') return configState.dingtalk
    return {}
  }
}))

import { buildAppStateSnapshot, emitAppStateSnapshotIfChanged, __resetSnapshotDedupeForTest } from './app-state-snapshot'

let home: string
let prevHome: string | undefined

beforeEach(() => {
  track.mockClear()
  __resetSnapshotDedupeForTest()
  configState.boss = {
    expectCompanies: '公司A,公司B',
    expectJobNameRegExpStr: '前端',
    jobFilterMatchType: 'ai',
    expectSalaryTypeList: [1, 4],
    expectWorkExpList: ['3-5年'],
    expectCityList: ['北京', '上海'],
    markAsNotActiveSelectedTimeRange: 7,
    jobFilterUseResume: true,
    jobFilterListBatchSize: 20,
    isSageTimeEnabled: true,
    jobSourceList: [
      { type: 'expect', enabled: true },
      { type: 'search', enabled: false }
    ]
  }
  prevHome = process.env.GEEKGEEKRUN_HOME
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-snapshot-'))
  process.env.GEEKGEEKRUN_HOME = home
  fs.mkdirSync(path.join(home, 'config'), { recursive: true })
  fs.writeFileSync(path.join(home, 'config', 'schedules.json'), JSON.stringify([{ id: 's1' }]))
})

afterEach(() => {
  if (prevHome === undefined) delete process.env.GEEKGEEKRUN_HOME
  else process.env.GEEKGEEKRUN_HOME = prevHome
  fs.rmSync(home, { recursive: true, force: true })
})

describe('app_state_snapshot', () => {
  it('只派生白名单字段且不包含用户内容', () => {
    const snapshot = buildAppStateSnapshot()
    expect(snapshot).toEqual({
      match_type: 'ai',
      llm_configured: true,
      llm_model_count: 1,
      enabled_resume_count: 1,
      job_source_enabled_count: 1,
      salary_type_count: 2,
      work_exp_count: 1,
      city_count: 2,
      active_time_range: 7,
      use_resume_for_ai: true,
      job_filter_list_batch_size: 20,
      sage_time_enabled: true,
      dingtalk_enabled: false,
      schedule_count: 1,
      oobe_completed: true,
      has_expect_company: true,
      has_expect_job_name_regex: true,
      has_expect_job_type_regex: false,
      has_expect_job_desc_regex: false,
      has_block_company_regex: false
    })
    const serialized = JSON.stringify(snapshot)
    expect(serialized).not.toContain('前端')
    expect(serialized).not.toContain('北京')
    expect(serialized).not.toContain('公司A')
    expect(serialized).not.toContain('example.com')
  })

  it('同一状态不重复上报，变化后再上报', () => {
    emitAppStateSnapshotIfChanged()
    expect(track).toHaveBeenCalledTimes(1)
    emitAppStateSnapshotIfChanged()
    expect(track).toHaveBeenCalledTimes(1)
    configState.boss = { ...configState.boss, jobFilterMatchType: 'regex' }
    emitAppStateSnapshotIfChanged()
    expect(track).toHaveBeenCalledTimes(2)
    expect(track).toHaveBeenLastCalledWith(
      'app_state_snapshot',
      expect.objectContaining({ match_type: 'regex' })
    )
  })
})
