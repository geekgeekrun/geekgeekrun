import fs from 'node:fs'
import path from 'node:path'
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from './bundled.mjs'
import { findSkillTool, getSupportedSkillTools, getToolPaths, resolveSkillHome } from './tools.mjs'
import { compareVersions, readSkillManaged, readSkillVersion } from './version.mjs'

function readSkillFile(skillDir, name) {
  const file = path.join(skillDir, name, 'SKILL.md')
  try {
    const raw = fs.readFileSync(file, 'utf8')
    return {
      name,
      exists: true,
      version: readSkillVersion(raw),
      managed: readSkillManaged(raw)
    }
  } catch {
    return { name, exists: false, version: null, managed: false }
  }
}

function resolveStatus(skills) {
  const present = skills.filter((skill) => skill.exists)
  if (present.length === 0) {
    return 'not-installed'
  }
  // 不是本程序写的（缺 managed 标记）或版本缺失/不可解析 → 未识别
  if (present.some((skill) => !skill.managed || !skill.version)) {
    return 'unknown'
  }
  // 本地比应用新：应用过旧，交给用户选择，不能自动写入
  if (present.some((skill) => compareVersions(skill.version, BUNDLED_SKILL_VERSION) > 0)) {
    return 'appOutdated'
  }
  const outdated = skills.some(
    (skill) =>
      !skill.exists ||
      !skill.version ||
      compareVersions(skill.version, BUNDLED_SKILL_VERSION) < 0
  )
  return outdated ? 'outdated' : 'installed'
}

function resolveInstalledVersion(skills) {
  const versions = skills
    .filter((skill) => Boolean(skill.exists && skill.version))
    .map((skill) => skill.version)
  if (versions.length === 0) {
    return null
  }
  return versions.sort(compareVersions)[0]
}

export function scanSkills(options = {}) {
  const home = options.home ?? resolveSkillHome()
  const platform = options.platform ?? process.platform
  const tools = getSupportedSkillTools(platform).map((tool) => {
    const paths = getToolPaths(home, tool, platform)
    const skills = BUNDLED_SKILLS.map((skill) => readSkillFile(paths.skillDir, skill.name))
    return {
      id: tool.id,
      label: tool.label,
      toolInstalled: fs.existsSync(paths.dataDir),
      skillDir: paths.skillDir,
      skillDirExists: fs.existsSync(paths.skillDir),
      status: resolveStatus(skills),
      installedVersion: resolveInstalledVersion(skills),
      skills
    }
  })
  return { bundledVersion: BUNDLED_SKILL_VERSION, tools }
}

export function scanTool(home, id, platform = process.platform) {
  const tool = findSkillTool(id)
  const paths = getToolPaths(home, tool, platform)
  const skills = BUNDLED_SKILLS.map((skill) => readSkillFile(paths.skillDir, skill.name))
  return {
    id: tool.id,
    label: tool.label,
    toolInstalled: fs.existsSync(paths.dataDir),
    skillDir: paths.skillDir,
    skillDirExists: fs.existsSync(paths.skillDir),
    status: resolveStatus(skills),
    installedVersion: resolveInstalledVersion(skills),
    skills
  }
}
