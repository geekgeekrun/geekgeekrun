import { describe, expect, it } from 'vitest'
import * as api from './index.mjs'

describe('skill-installer 入口', () => {
  it('导出 UI / daemon / MCP 共用的全部能力', () => {
    for (const name of [
      'BUNDLED_SKILLS',
      'BUNDLED_SKILL_VERSION',
      'ensureSkills',
      'installSkills',
      'deleteSkills',
      'requestSkillInstallCancel',
      'scanSkills',
      'scanTool',
      'withManagedMarker',
      'resolveSkillHome',
      'SKILL_TOOL_IDS',
      'readSkillVersion',
      'compareVersions'
    ]) {
      expect(api, `缺少导出 ${name}`).toHaveProperty(name)
    }
    expect(api.BUNDLED_SKILL_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
