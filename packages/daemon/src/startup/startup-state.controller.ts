import fs from 'node:fs'
import path from 'node:path'
import { Controller, Get, Inject } from '@nestjs/common'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import { pickUsableLlmConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/llm-job-filter.mjs'
import { ConfigService } from '../config/config.service.js'
import { summarizeStartupState, type StartupState } from './startup-state.js'

/**
 * `/api/startup-state` —— Agent 开始求职前的两项检查。
 *
 * 只读、只返回摘要：
 * - 协议标记：与 UI 的 `isFirstLaunchNoticeApproveFlagExist()` 用同一个文件，
 *   判定「存在即已同意」；不解析内容，也不代替用户写入。
 * - 筛选条件：经 `ConfigService` 读 `boss.json`，与配置页走同一条白名单/解析路径。
 *
 * 凭据边界：`storage/` 下的 cookie、`config/resumes.json` 都不进入返回值。
 * 端点不标 `@Public()`，因此沿用全局令牌守卫（与 `/api/config` 一致）。
 */
@Controller('api/startup-state')
export class StartupStateController {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  @Get()
  get(): StartupState {
    const agreementFlagPath = path.join(
      getRuntimeFolderPath(),
      'storage',
      'ui-first-launch-notice-flag'
    )
    // UI 的首次启动标记：存在即已同意；不读内容，避免版本号变化导致误判
    const agreementAccepted = fs.existsSync(agreementFlagPath)
    const bossConfig = this.config.get('boss.json').data
    // AI 匹配与 Prompt→正则都依赖 llm.json；没有可用配置时调用方要先引导用户配置
    const llmConfigured = pickUsableLlmConfig(this.config.get('llm.json').data) !== null
    return summarizeStartupState({ agreementAccepted, bossConfig, llmConfigured })
  }
}
