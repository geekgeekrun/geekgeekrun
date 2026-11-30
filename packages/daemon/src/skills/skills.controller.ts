import { Body, Controller, Inject, Post } from '@nestjs/common'
import { ensureSkills } from '@geekgeekrun/utils/skill-installer/ensure.mjs'
import { isSkillToolId, resolveSkillHome } from '@geekgeekrun/utils/skill-installer/tools.mjs'
import { DAEMON_CONTEXT, DaemonContext } from '../runtime/daemon-context.js'

/**
 * `POST /api/skills/ensure` —— Agent Skill 启动前自检。
 *
 * 语义刻意保守：只有「带本程序安装标记、且本地版本低于内置版本」的副本会被自动升级；
 * 本地更高（appOutdated）、未识别（unmanaged）、未安装（notInstalled）都只报告，不写文件。
 * 这样 Skill 可以在每次运行前无脑调用，而不会静默覆盖用户的其它 Skill 或降级较新的副本。
 *
 * `latestRelease` 目前恒为 null：daemon 不做联网检查。调用方若自己知道最新版本可以比对，
 * `releasePageUrl` 始终给出，用于「升级应用」入口。
 */
@Controller('api/skills')
export class SkillsController {
  constructor(@Inject(DAEMON_CONTEXT) private readonly ctx: DaemonContext) {}

  @Post('ensure')
  ensure(@Body() body: { downgradeToolIds?: unknown } = {}) {
    // 只有调用方明确列出工具 id 才允许降级覆盖；数组元素仍由安装层按白名单过滤
    const downgradeToolIds = Array.isArray(body.downgradeToolIds)
      ? body.downgradeToolIds.filter(isSkillToolId)
      : []
    return ensureSkills({
      home: resolveSkillHome(),
      appVersion: this.ctx.version,
      downgradeToolIds
    })
  }
}
