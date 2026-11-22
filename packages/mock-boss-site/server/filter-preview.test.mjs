import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readBossConfig, resolveBossConfigPath } from './filter-preview.mjs'
import { setSimulationRunning } from './simulation-state.mjs'

const tempDirs = []
const originalBossConfig = process.env.MOCK_BOSS_CONFIG
const originalRunConfig = process.env.MOCK_RUN_CONFIG

function writeTempConfig(name, config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-filter-preview-'))
  tempDirs.push(dir)
  const filePath = path.join(dir, name)
  fs.writeFileSync(filePath, JSON.stringify(config))
  return filePath
}

afterEach(() => {
  setSimulationRunning(false)
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  if (originalBossConfig === undefined) delete process.env.MOCK_BOSS_CONFIG
  else process.env.MOCK_BOSS_CONFIG = originalBossConfig
  if (originalRunConfig === undefined) delete process.env.MOCK_RUN_CONFIG
  else process.env.MOCK_RUN_CONFIG = originalRunConfig
})

describe('readBossConfig 的配置来源', () => {
  it('未运行时读取配置页的预览配置', () => {
    process.env.MOCK_BOSS_CONFIG = writeTempConfig('boss.json', {
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: '预览配置'
    })
    process.env.MOCK_RUN_CONFIG = writeTempConfig('run-boss.json', {
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: '运行快照'
    })

    expect(resolveBossConfigPath()).toBe(process.env.MOCK_BOSS_CONFIG)
    expect(readBossConfig().jobFilterLlmPrompt).toBe('预览配置')
  })

  it('模拟运行期间读取运行快照，忽略预览配置改动', () => {
    process.env.MOCK_BOSS_CONFIG = writeTempConfig('boss.json', {
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: '运行开始后改的预览配置'
    })
    process.env.MOCK_RUN_CONFIG = writeTempConfig('run-boss.json', {
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: '点击时的运行快照'
    })
    setSimulationRunning(true)

    expect(resolveBossConfigPath()).toBe(process.env.MOCK_RUN_CONFIG)
    expect(readBossConfig().jobFilterLlmPrompt).toBe('点击时的运行快照')
  })

  it('运行结束、没有任何覆盖文件时回退到运行时目录的 boss.json', () => {
    delete process.env.MOCK_BOSS_CONFIG
    delete process.env.MOCK_RUN_CONFIG
    setSimulationRunning(false)

    expect(resolveBossConfigPath().endsWith(path.join('config', 'boss.json'))).toBe(true)
  })
})
