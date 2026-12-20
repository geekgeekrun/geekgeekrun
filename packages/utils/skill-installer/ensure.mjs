import { BUNDLED_SKILL_VERSION } from './bundled.mjs'
import { installSkills } from './install.mjs'
import { scanSkills } from './scan.mjs'
import { resolveSkillHome } from './tools.mjs'

export const SKILL_RELEASE_PAGE_URL =
  'https://github.com/geekgeekrun/geekgeekrun/releases/latest'

/**
 * 启动前自检。
 *
 * 只对「带 managed 标记且本地低于内置版本」的副本自动升级；本地更高（appOutdated）、
 * 未识别（unmanaged）与未安装（notInstalled）都不写文件。
 */
export async function ensureSkills(options = {}) {
  const home = options.home ?? resolveSkillHome()
  const downgradeToolIds = options.downgradeToolIds ?? []
  const scan = scanSkills({ home, platform: options.platform })
  const results = []

  for (const tool of scan.tools) {
    const base = {
      toolId: tool.id,
      label: tool.label,
      installedVersion: tool.installedVersion
    }
    if (tool.status === 'not-installed') {
      results.push({ ...base, status: 'notInstalled' })
      continue
    }
    if (tool.status === 'unknown') {
      results.push({ ...base, status: 'unmanaged' })
      continue
    }
    if (tool.status === 'appOutdated') {
      // 只有调用方带着「用户已明确选择降级覆盖」的 id 才写；否则只报告
      if (!downgradeToolIds.includes(tool.id)) {
        results.push({ ...base, status: 'appOutdated' })
        continue
      }
      try {
        const [installed] = await installSkills([tool.id], {
          home,
          platform: options.platform,
          delayMs: 0,
          allowDowngradeIds: [tool.id]
        })
        if (installed?.status === 'success') {
          results.push({ ...base, status: 'updated', to: BUNDLED_SKILL_VERSION })
        } else {
          results.push({
            ...base,
            status: 'failed',
            error: installed?.error ?? '安装失败'
          })
        }
      } catch (err) {
        results.push({
          ...base,
          status: 'failed',
          error: err instanceof Error ? err.message : String(err)
        })
      }
      continue
    }
    if (tool.status === 'installed') {
      results.push({ ...base, status: 'upToDate' })
      continue
    }

    try {
      const [installed] = await installSkills([tool.id], {
        home,
        platform: options.platform,
        delayMs: 0
      })
      if (installed?.status === 'success') {
        results.push({
          ...base,
          status: 'updated',
          to: BUNDLED_SKILL_VERSION
        })
      } else {
        results.push({
          ...base,
          status: 'failed',
          error: installed?.error ?? '安装失败'
        })
      }
    } catch (err) {
      results.push({
        ...base,
        status: 'failed',
        error: err instanceof Error ? err.message : String(err)
      })
    }
  }

  return {
    appVersion: options.appVersion ?? null,
    bundledVersion: BUNDLED_SKILL_VERSION,
    latestRelease: options.latestRelease ?? null,
    releasePageUrl: SKILL_RELEASE_PAGE_URL,
    results
  }
}
