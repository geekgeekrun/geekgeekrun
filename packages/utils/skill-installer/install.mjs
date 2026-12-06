import fs from 'node:fs'
import path from 'node:path'
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from './bundled.mjs'
import { scanTool } from './scan.mjs'
import { withManagedMarker } from './skill-content.mjs'
import {
  findSkillTool,
  getToolPaths,
  isSkillToolId,
  isToolSupportedOnPlatform,
  resolveSkillHome
} from './tools.mjs'

let cancelRequested = false

export function requestSkillInstallCancel() {
  cancelRequested = true
}

function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tempPath, content, 'utf8')
  try {
    fs.renameSync(tempPath, filePath)
  } catch {
    fs.rmSync(filePath, { force: true })
    fs.renameSync(tempPath, filePath)
  }
}

function readTraeConfig(configPath) {
  if (!fs.existsSync(configPath)) {
    return {}
  }
  let raw
  try {
    // Trae / Trae CN 会写带 UTF-8 BOM 的 JSON；JSON.parse 遇到 BOM 会直接失败
    raw = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '')
  } catch (err) {
    throw new Error(`读取 skill-config.json 失败：${err.message}`)
  }
  try {
    const value = JSON.parse(raw)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    throw new Error('skill-config.json 不是合法 JSON，已保留原文件')
  }
}

function managedSkillsOf(config) {
  return config.managedSkills &&
    typeof config.managedSkills === 'object' &&
    !Array.isArray(config.managedSkills)
    ? config.managedSkills
    : {}
}

function mergeTraeSkillConfig(configPath, skillNames) {
  const config = readTraeConfig(configPath)
  const managed = managedSkillsOf(config)
  for (const name of skillNames) {
    managed[name] = 'user_upload'
  }
  config.managedSkills = managed
  writeFileAtomic(configPath, `${JSON.stringify(config, null, 2)}\n`)
}

function removeTraeSkillConfig(configPath, skillNames) {
  if (!fs.existsSync(configPath)) {
    return
  }
  const config = readTraeConfig(configPath)
  const managed = managedSkillsOf(config)
  for (const name of skillNames) {
    delete managed[name]
  }
  config.managedSkills = managed
  writeFileAtomic(configPath, `${JSON.stringify(config, null, 2)}\n`)
}

function resolveAction(status, force, allowDowngrade) {
  if (status === 'appOutdated') {
    return allowDowngrade ? 'upgrade' : 'noop'
  }
  if (force) {
    return status === 'not-installed' || status === 'unknown' ? 'install' : 'upgrade'
  }
  if (status === 'installed') {
    return 'noop'
  }
  if (status === 'outdated') {
    return 'upgrade'
  }
  return 'install'
}

function toErrorMessage(err) {
  return err instanceof Error ? err.message : String(err)
}

/**
 * 按顺序安装/升级。失败隔离；停止在工具之间生效。
 * `forceToolIds` 用于重装；`allowDowngradeIds` 只有用户显式选择降级覆盖时才传。
 */
export async function installSkills(toolIds, options = {}) {
  const home = options.home ?? resolveSkillHome()
  const platform = options.platform ?? process.platform
  const delayMs = options.delayMs ?? 0
  const forceToolIds = options.forceToolIds ?? []
  const allowDowngradeIds = options.allowDowngradeIds ?? []
  cancelRequested = false

  const ids = Array.from(
    new Set(
      toolIds
        .filter(isSkillToolId)
        .filter((id) => isToolSupportedOnPlatform(findSkillTool(id), platform))
    )
  )
  const results = []

  for (let index = 0; index < ids.length; index += 1) {
    if (cancelRequested) {
      break
    }
    const toolId = ids[index]
    const tool = findSkillTool(toolId)
    const state = scanTool(home, toolId, platform)
    const action = resolveAction(
      state.status,
      forceToolIds.includes(toolId),
      allowDowngradeIds.includes(toolId)
    )
    const progressBase = {
      toolId,
      label: tool.label,
      index: index + 1,
      total: ids.length,
      action
    }
    options.onProgress?.({ phase: 'start', ...progressBase })

    try {
      if (action !== 'noop') {
        const paths = getToolPaths(home, tool, platform)
        // 先合并配置：配置损坏时在写 Skill 之前失败，不留半装状态
        if (paths.configPath) {
          mergeTraeSkillConfig(
            paths.configPath,
            BUNDLED_SKILLS.map((skill) => skill.name)
          )
        }
        for (const skill of BUNDLED_SKILLS) {
          writeFileAtomic(
            path.join(paths.skillDir, skill.name, 'SKILL.md'),
            withManagedMarker(skill.content)
          )
        }
      }
      results.push({
        toolId,
        label: tool.label,
        action,
        status: 'success',
        previousVersion: state.installedVersion,
        version: BUNDLED_SKILL_VERSION,
        ...(toolId === 'chatgpt'
          ? { note: '若 ChatGPT 桌面版未识别，请在 Plugins → Skills 中上传/启用' }
          : {})
      })
    } catch (err) {
      results.push({
        toolId,
        label: tool.label,
        action,
        status: 'failed',
        previousVersion: state.installedVersion,
        version: BUNDLED_SKILL_VERSION,
        error: toErrorMessage(err)
      })
    }

    options.onProgress?.({ phase: 'done', ...progressBase })
    if (delayMs > 0 && index < ids.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }

  return results
}

export async function deleteSkills(toolIds, options = {}) {
  const home = options.home ?? resolveSkillHome()
  const platform = options.platform ?? process.platform
  const delayMs = options.delayMs ?? 0
  cancelRequested = false

  const ids = Array.from(
    new Set(
      toolIds
        .filter(isSkillToolId)
        .filter((id) => isToolSupportedOnPlatform(findSkillTool(id), platform))
    )
  )
  const results = []

  for (let index = 0; index < ids.length; index += 1) {
    if (cancelRequested) {
      break
    }
    const toolId = ids[index]
    const tool = findSkillTool(toolId)
    try {
      const paths = getToolPaths(home, tool, platform)
      // 先改配置：配置损坏时直接失败，Skill 目录保持不动
      if (paths.configPath) {
        removeTraeSkillConfig(
          paths.configPath,
          BUNDLED_SKILLS.map((skill) => skill.name)
        )
      }
      for (const skill of BUNDLED_SKILLS) {
        fs.rmSync(path.join(paths.skillDir, skill.name), { recursive: true, force: true })
      }
      results.push({ toolId, label: tool.label, status: 'success' })
    } catch (err) {
      results.push({ toolId, label: tool.label, status: 'failed', error: toErrorMessage(err) })
    }
    if (delayMs > 0 && index < ids.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }

  return results
}
