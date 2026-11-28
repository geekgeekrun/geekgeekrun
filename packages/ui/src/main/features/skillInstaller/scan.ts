import fs from 'node:fs'
import path from 'node:path'
import type {
  SkillFileState,
  SkillScanResult,
  SkillToolStatus,
  ToolSkillState
} from '../../../common/skillInstaller'
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from './bundled-skills'
import { findSkillTool, getToolPaths, resolveSkillHome, SKILL_TOOLS } from './tools'
import { compareVersions, readSkillVersion } from './version'

export interface ScanOptions {
  /** 技能根目录；测试可注入，默认 `resolveSkillHome()` */
  home?: string
}

function readSkillFile(skillDir: string, name: string): SkillFileState {
  const file = path.join(skillDir, name, 'SKILL.md')
  try {
    return { name, exists: true, version: readSkillVersion(fs.readFileSync(file, 'utf8')) }
  } catch {
    return { name, exists: false, version: null }
  }
}

function resolveStatus(skills: SkillFileState[]): SkillToolStatus {
  const present = skills.filter((skill) => skill.exists)
  if (present.length === 0) {
    return 'not-installed'
  }
  // 版本缺失/不可解析优先按「未识别」：可能由其它应用创建，不能当成普通的旧版本覆盖
  if (present.some((skill) => !skill.version)) {
    return 'unknown'
  }
  const outdated = skills.some(
    (skill) =>
      !skill.exists ||
      !skill.version ||
      compareVersions(skill.version, BUNDLED_SKILL_VERSION) < 0
  )
  return outdated ? 'outdated' : 'installed'
}

/**
 * 已安装版本取已解析版本的较低者；只有未识别（版本缺失）时返回 null。
 * 未识别的展示交给状态列，不用 0.0.0 冒充版本。
 */
function resolveInstalledVersion(skills: SkillFileState[]): string | null {
  const versions = skills
    .filter((skill): skill is SkillFileState & { version: string } =>
      Boolean(skill.exists && skill.version)
    )
    .map((skill) => skill.version)
  if (versions.length === 0) {
    return null
  }
  return versions.sort(compareVersions)[0]
}

export function scanSkills(options: ScanOptions = {}): SkillScanResult {
  const home = options.home ?? resolveSkillHome()
  const tools: ToolSkillState[] = SKILL_TOOLS.map((tool) => {
    const paths = getToolPaths(home, tool)
    const skills = BUNDLED_SKILLS.map((skill) => readSkillFile(paths.skillDir, skill.name))
    return {
      id: tool.id,
      label: tool.label,
      toolInstalled: fs.existsSync(paths.dataDir),
      skillDir: paths.skillDir,
      status: resolveStatus(skills),
      installedVersion: resolveInstalledVersion(skills),
      skills
    }
  })
  return { bundledVersion: BUNDLED_SKILL_VERSION, tools }
}

/** 供安装器复用：某工具的当前状态（工具 id 已校验） */
export function scanTool(home: string, id: ToolSkillState['id']): ToolSkillState {
  const tool = findSkillTool(id)
  const paths = getToolPaths(home, tool)
  const skills = BUNDLED_SKILLS.map((skill) => readSkillFile(paths.skillDir, skill.name))
  return {
    id: tool.id,
    label: tool.label,
    toolInstalled: fs.existsSync(paths.dataDir),
    skillDir: paths.skillDir,
    status: resolveStatus(skills),
    installedVersion: resolveInstalledVersion(skills),
    skills
  }
}
