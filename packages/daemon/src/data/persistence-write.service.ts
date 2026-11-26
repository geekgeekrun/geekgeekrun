/**
 * 守护进程侧的数据库写入逻辑。
 *
 * 从 `@geekgeekrun/sqlite-plugin/src/handlers.ts` 迁入（P9 sqlite-plugin 端点化）。
 * 默认内部通过 `getDataSource()` 获取连接，测试场景可通过 `ds?` 参数注入。
 */
import { DataSource, Raw } from 'typeorm'
import { maskApiSecret } from '@geekgeekrun/utils/api-secret.mjs'
import { getDataSource } from './data-source.js'
import { JobMatchMethod } from '../enums.js'
import { AiMatchRecord } from '../entities/AiMatchRecord.js'
import { BossActiveStatusRecord } from '../entities/BossActiveStatusRecord.js'
import { BossInfo } from '../entities/BossInfo.js'
import { CompanyInfo } from '../entities/CompanyInfo.js'
import { JobInfo } from '../entities/JobInfo.js'
import { parseCompanyScale, parseSalary } from '../utils/parser.js'
import { ChatStartupLog } from '../entities/ChatStartupLog.js'
import { BossInfoChangeLog } from '../entities/BossInfoChangeLog.js'
import { CompanyInfoChangeLog } from '../entities/CompanyInfoChangeLog.js'
import { JobInfoChangeLog } from '../entities/JobInfoChangeLog.js'
import { MarkAsNotSuitLog } from '../entities/MarkAsNotSuitLog.js'
import { ChatMessageRecord } from '../entities/ChatMessageRecord.js'
import { LlmModel } from '../entities/LlmModel.js'
import { LlmModelUsageRecord } from '../entities/LlmModelUsageRecord.js'
import { getModelHashId } from '../utils/model-hash.js'
import { JobHireStatusRecord } from '../entities/JobHireStatusRecord.js'
import { UserInfo } from '../entities/UserInfo.js'
import { saveFilterConditionSnapshot } from './condition-snapshot.js'

function getBossInfoIfIsEqual(savedOne: any, currentOne: any): boolean {
  if (savedOne === currentOne) return true
  if ((savedOne !== null && currentOne === null) || (savedOne === null && currentOne !== null)) return false
  if (['__ggr_encryptBrandId', 'brandName', 'title', 'name'].some(key => savedOne[key] !== currentOne[key])) return false
  return true
}

function getCompanyInfoIfIsEqual(savedOne: any, currentOne: any): boolean {
  if (savedOne === currentOne) return true
  if ((savedOne !== null && currentOne === null) || (savedOne === null && currentOne !== null)) return false
  if (['brandName', 'stage', 'scale', 'industry', 'introduce'].some(key => savedOne[key] !== currentOne[key])) return false
  if ([...(currentOne.labels ?? [])].sort().join('-') !== [...(savedOne.labels ?? [])].sort().join('-')) return false
  return true
}

function cleanMultiLineTextForCompare(input: string): string {
  return input
    .replace(/\n\s*\n+/g, '\n')
    .replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/gm, '')
}

function getJobInfoIfIsEqual(savedOne: any, currentOne: any): boolean {
  if (savedOne === currentOne) return true
  if ((savedOne !== null && currentOne === null) || (savedOne === null && currentOne !== null)) return false
  if ([
    'encryptUserId', 'invalidStatus', 'jobName', 'positionName',
    'locationName', 'experienceName', 'degreeName', 'salaryDesc',
    'payTypeDesc', 'address', 'jobStatusDesc'
  ].some(key => savedOne[key] !== currentOne[key])) return false
  if (cleanMultiLineTextForCompare(savedOne.postDescription?.trim() ?? '') !==
      cleanMultiLineTextForCompare(currentOne.postDescription?.trim() ?? '')) return false
  if ([...(currentOne.showSkills ?? [])].sort().join('-') !== [...(savedOne.showSkills ?? [])].sort().join('-')) return false
  return true
}

async function resolveDs(ds?: DataSource): Promise<DataSource> {
  return ds ?? (await getDataSource())
}

// ========== 写入函数 ==========

export async function saveJobInfoFromRecommendPage(
  _jobInfo: any,
  ds?: DataSource
): Promise<void> {
  const _ds = await resolveDs(ds)
  const { bossInfo, brandComInfo, jobInfo } = _jobInfo

  bossInfo['__ggr_encryptBrandId'] = brandComInfo.encryptBrandId
  bossInfo['__ggr_encryptBossId'] = jobInfo.encryptUserId

  // BossInfo + change log
  const bossLogRepo = _ds.getRepository(BossInfoChangeLog)
  let lastBoss: any = null
  try {
    lastBoss = JSON.parse((await bossLogRepo.findOne({
      where: { encryptBossId: jobInfo.encryptUserId }, order: { updateTime: 'DESC' }
    }))!.dataAsJson)
  } catch { /* 无变化 */ }

  if (!getBossInfoIfIsEqual(lastBoss, bossInfo)) {
    const log = new BossInfoChangeLog()
    log.dataAsJson = JSON.stringify(bossInfo)
    log.encryptBossId = jobInfo.encryptUserId
    log.updateTime = new Date()
    await bossLogRepo.save(log)
  }

  const boss = new BossInfo()
  boss.encryptBossId = jobInfo.encryptUserId
  boss.encryptCompanyId = brandComInfo.encryptBrandId
  boss.name = bossInfo.name
  boss.title = bossInfo.title
  boss.date = new Date()
  await _ds.getRepository(BossInfo).save(boss)

  // CompanyInfo + change log
  const companyLogRepo = _ds.getRepository(CompanyInfoChangeLog)
  let lastCompany: any = null
  try {
    lastCompany = JSON.parse((await companyLogRepo.findOne({
      where: { encryptCompanyId: brandComInfo.encryptBrandId }, order: { updateTime: 'DESC' }
    }))!.dataAsJson)
  } catch { /* 无变化 */ }

  if (!getCompanyInfoIfIsEqual(lastCompany, brandComInfo)) {
    const log = new CompanyInfoChangeLog()
    log.dataAsJson = JSON.stringify(brandComInfo)
    log.encryptCompanyId = brandComInfo.encryptBrandId
    log.updateTime = new Date()
    await companyLogRepo.save(log)
  }

  const company = new CompanyInfo()
  company.encryptCompanyId = brandComInfo.encryptBrandId
  company.brandName = brandComInfo.brandName
  company.name = brandComInfo.customerBrandName
  company.industryName = brandComInfo.industryName
  company.stageName = brandComInfo.stageName
  const [scaleLow, scaleHigh] = parseCompanyScale(brandComInfo.scaleName)
  company.scaleLow = scaleLow ?? undefined
  company.scaleHigh = scaleHigh ?? undefined
  await _ds.getRepository(CompanyInfo).save(company)

  // JobInfo + change log
  const jobLogRepo = _ds.getRepository(JobInfoChangeLog)
  let lastJob: any = null
  try {
    lastJob = JSON.parse((await jobLogRepo.findOne({
      where: { encryptJobId: jobInfo.encryptId }, order: { updateTime: 'DESC' }
    }))!.dataAsJson)
  } catch { /* 无变化 */ }

  if (!getJobInfoIfIsEqual(lastJob, jobInfo)) {
    const log = new JobInfoChangeLog()
    log.dataAsJson = JSON.stringify(jobInfo)
    log.encryptJobId = jobInfo.encryptId
    log.updateTime = new Date()
    await jobLogRepo.save(log)
  }

  const job = new JobInfo()
  const salary = parseSalary(jobInfo.salaryDesc)
  Object.assign(job, {
    address: jobInfo.address,
    degreeName: jobInfo.degreeName,
    description: jobInfo.postDescription,
    encryptBossId: jobInfo.encryptUserId,
    encryptCompanyId: brandComInfo.encryptBrandId,
    encryptJobId: jobInfo.encryptId,
    jobName: jobInfo.jobName,
    positionName: jobInfo.positionName,
    experienceName: jobInfo.experienceName,
    salaryHigh: salary.high,
    salaryLow: salary.low,
    salaryMonth: salary.month,
    salaryType: salary.type ?? undefined,
    salaryDesc: jobInfo.salaryDesc ?? undefined
  })
  await _ds.getRepository(JobInfo).save(job)

  // BossActiveStatusRecord
  const statusRepo = _ds.getRepository(BossActiveStatusRecord)
  const newest = await statusRepo.findOne({
    where: { encryptBossId: boss.encryptBossId }, order: { updateTime: 'DESC' }
  })
  const rec = new BossActiveStatusRecord()
  rec.encryptBossId = boss.encryptBossId
  rec.updateTime = new Date()
  rec.lastActiveStatus = bossInfo.activeTimeDesc
  if (newest && newest.lastActiveStatus === bossInfo.activeTimeDesc) {
    rec.id = newest.id
  }
  await statusRepo.save(rec)
}

/**
 * 保存当前登录账号。
 *
 * 迁移到 daemon 端点时这一段被漏掉了：旧实现在 `userInfoResponse` hook 里
 * `userInfoRepository.save({ encryptUserId, name })`，新实现只留了一句
 * 「暂未通过 daemon 端点暴露——这里只存到内存」。后果不是立刻可见的：
 * `VChatStartupLog` / `VMarkAsNotSuitLog` 都 `LEFT JOIN user_info` 并取
 * `user_info.name as userName`，`user_info` 不再写入 ⇒ 新数据的 userName 恒为 NULL。
 */
export async function saveUserInfo(
  userInfo: { encryptUserId?: string; name?: string },
  ds?: DataSource
): Promise<void> {
  if (!userInfo?.encryptUserId) {
    return
  }
  const _ds = await resolveDs(ds)
  const entity = new UserInfo()
  entity.encryptUserId = userInfo.encryptUserId
  entity.name = userInfo.name ?? ''
  await _ds.getRepository(UserInfo).save(entity)
}

export async function saveChatStartupRecord(
  _jobInfo: any,
  ctx: { encryptUserId: string },
  opts: {
    autoStartupChatRecordId?: number; chatStartupFrom?: any; jobSource?: any;
    matchMethod?: JobMatchMethod; aiMatchRecordId?: number;
    /** 开聊时生效的筛选条件；由服务端规范化 + 按内容 hash 去重 */
    filterConditions?: unknown;
  } = {},
  ds?: DataSource
): Promise<void> {
  const _ds = await resolveDs(ds)
  const { jobInfo } = _jobInfo
  const filterConditionSnapshotId =
    opts.filterConditions && typeof opts.filterConditions === 'object'
      ? await saveFilterConditionSnapshot(_ds, opts.filterConditions)
      : undefined
  const log = new ChatStartupLog()
  // 逐字段枚举，**不要**写成 `...opts`。
  //
  // 旧实现（sqlite-plugin/handlers.ts，已删）用解构默认值把允许的字段列死；迁成
  // HTTP 端点时改成了展开整个 opts，而 opts 直接来自请求体（records.controller
  // 的 `@Body() body: any`）。于是任意键都会被 Object.assign 到实体上——其中
  // `id` 最要命：主键一旦被设上，`save()` 就从 INSERT 变成对既有行的 UPDATE。
  // 同文件的 saveMarkAsNotSuitRecord 一直是逐字段写的，两者本就该一致。
  Object.assign(log, {
    date: new Date(),
    encryptCurrentUserId: ctx.encryptUserId,
    encryptJobId: jobInfo.encryptId,
    autoStartupChatRecordId: opts.autoStartupChatRecordId,
    chatStartupFrom: opts.chatStartupFrom,
    jobSource: opts.jobSource,
    matchMethod: opts.matchMethod,
    aiMatchRecordId: opts.aiMatchRecordId,
    filterConditionSnapshotId
  })
  await _ds.getRepository(ChatStartupLog).save(log)
}

export async function saveMarkAsNotSuitRecord(
  _jobInfo: any,
  ctx: { encryptUserId: string },
  opts: {
    autoStartupChatRecordId?: number; markFrom?: any; extInfo?: any;
    markReason?: number | string; markOp?: number | string; jobSource?: any;
    /** 本次命中的**全部**原因（MarkAsNotSuitReason[]） */
    notSuitReasons?: number[];
    /** 标记时生效的筛选条件；由服务端规范化 + 按内容 hash 去重 */
    filterConditions?: unknown;
    matchMethod?: JobMatchMethod;
    aiMatchRecordId?: number;
  } = {},
  ds?: DataSource
): Promise<void> {
  const _ds = await resolveDs(ds)
  const { jobInfo } = _jobInfo

  const reasons = Array.isArray(opts.notSuitReasons)
    ? [...new Set(
        opts.notSuitReasons.filter(
          (reason): reason is number => typeof reason === 'number' && Number.isInteger(reason)
        )
      )]
    : []
  // 旧调用方/手动标记没有数组：至少把主原因记进去，避免新旧数据口径分裂
  if (reasons.length === 0 && typeof opts.markReason === 'number') {
    reasons.push(opts.markReason)
  }

  const filterConditionSnapshotId =
    opts.filterConditions && typeof opts.filterConditions === 'object'
      ? await saveFilterConditionSnapshot(_ds, opts.filterConditions)
      : undefined

  const log = new MarkAsNotSuitLog()
  Object.assign(log, {
    date: new Date(),
    encryptCurrentUserId: ctx.encryptUserId,
    encryptJobId: jobInfo.encryptId,
    autoStartupChatRecordId: opts.autoStartupChatRecordId,
    markFrom: opts.markFrom,
    markReason: opts.markReason,
    extInfo: opts.extInfo ? JSON.stringify(opts.extInfo) : undefined,
    markOp: opts.markOp,
    jobSource: opts.jobSource,
    notSuitReasons: reasons.length ? JSON.stringify(reasons) : undefined,
    filterConditionSnapshotId,
    matchMethod: opts.matchMethod,
    aiMatchRecordId: opts.aiMatchRecordId
  })
  await _ds.getRepository(MarkAsNotSuitLog).save(log)
}

/**
 * 保存一条 AI 匹配记录并返回（含自增 id）。
 *
 * `matchScore` 列非空：模型没给出可解析评分时存 -1。其余文本字段为空则存 NULL。
 */
export async function saveAiMatchRecord(
  record: {
    encryptJobId?: unknown
    matchScore?: unknown
    explain?: unknown
    reason?: unknown
    thinkingContent?: unknown
  },
  ds?: DataSource
): Promise<AiMatchRecord> {
  const _ds = await resolveDs(ds)
  const encryptJobId =
    typeof record?.encryptJobId === 'string' ? record.encryptJobId.trim() : ''
  if (!encryptJobId) throw new Error('encryptJobId is required')

  const score = Number(record?.matchScore)
  const rounded = Number.isFinite(score) ? Math.round(score) : -1
  const toText = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined

  const entity = new AiMatchRecord()
  Object.assign(entity, {
    encryptJobId,
    date: new Date(),
    matchScore: rounded < 0 ? -1 : Math.min(100, rounded),
    explain: toText(record?.explain),
    reason: toText(record?.reason),
    thinkingContent: toText(record?.thinkingContent)
  })
  return _ds.getRepository(AiMatchRecord).save(entity)
}

export async function saveChatMessageRecord(
  records: ChatMessageRecord[],
  ds?: DataSource
): Promise<void> {
  const _ds = await resolveDs(ds)
  const list = records.map(it => Object.assign(new ChatMessageRecord(), it))
  await _ds.getRepository(ChatMessageRecord).save(list)
}

/** 用量记录入参：只允许这些字段落到实体，`friendlyName` 仅用于模型登记 */
export type LlmUsageRecordInput = Pick<
  LlmModelUsageRecord,
  | 'providerCompleteApiUrl'
  | 'model'
  | 'providerApiSecret'
  | 'completionTokens'
  | 'promptTokens'
  | 'promptCacheHitTokens'
  | 'promptCacheMissTokens'
  | 'totalTokens'
  | 'requestStartTime'
  | 'requestEndTime'
  | 'hasError'
  | 'errorMessage'
  | 'requestScene'
> & { friendlyName?: string | null }

/**
 * 保存 LLM 用量：先按 `modelHashId` 登记模型（已存在则跳过），再写用量记录。
 *
 * 密钥在这里统一脱敏——HTTP 入参里仍是密钥原文（请求本身需要它），
 * 但任何落库列都只保存 `maskApiSecret` 的结果。
 */
export async function saveGptCompletionRequestRecord(
  records: LlmUsageRecordInput[],
  ds?: DataSource
): Promise<void> {
  const _ds = await resolveDs(ds)
  const usageRepo = _ds.getRepository(LlmModelUsageRecord)
  const modelRepo = _ds.getRepository(LlmModel)
  const registered = new Set<string>()
  const list: LlmModelUsageRecord[] = []

  for (const record of records) {
    const modelHashId = getModelHashId(
      record.providerCompleteApiUrl,
      record.providerApiSecret,
      record.model
    )
    const maskedSecret =
      record.providerApiSecret == null ? undefined : maskApiSecret(record.providerApiSecret)

    if (!registered.has(modelHashId)) {
      registered.add(modelHashId)
      // 逐字段白名单：请求体里的 id / friendlyName / 任意多余键都不落到用量实体
      await modelRepo
        .createQueryBuilder()
        .insert()
        .into(LlmModel)
        .values({
          modelHashId,
          providerCompleteApiUrl: record.providerCompleteApiUrl,
          model: record.model,
          providerApiSecret: maskedSecret,
          friendlyName:
            typeof record.friendlyName === 'string' && record.friendlyName.trim()
              ? record.friendlyName.trim()
              : undefined
        })
        .orIgnore()
        .execute()
    }

    const usage = new LlmModelUsageRecord()
    Object.assign(usage, {
      providerCompleteApiUrl: record.providerCompleteApiUrl,
      model: record.model,
      providerApiSecret: maskedSecret,
      completionTokens: record.completionTokens,
      promptTokens: record.promptTokens,
      promptCacheHitTokens: record.promptCacheHitTokens,
      promptCacheMissTokens: record.promptCacheMissTokens,
      totalTokens: record.totalTokens,
      requestStartTime: record.requestStartTime,
      requestEndTime: record.requestEndTime,
      hasError: record.hasError,
      errorMessage: record.errorMessage,
      requestScene: record.requestScene,
      modelHashId
    })
    list.push(usage)
  }

  if (list.length) {
    await usageRepo.save(list)
  }
}

export async function saveJobHireStatusRecord(
  record: JobHireStatusRecord,
  ds?: DataSource
): Promise<void> {
  const _ds = await resolveDs(ds)
  await _ds.getRepository(JobHireStatusRecord).save(record)
}

// ========== 查询函数 ==========

export async function getNotSuitMarkRecordsInLastSomeDays(days = 0, ds?: DataSource) {
  const _ds = await resolveDs(ds)
  const repo = _ds.getRepository(MarkAsNotSuitLog)
  return repo.findBy({
    date: Raw(alias => `DATE(${alias}) >= DATE('${new Date(Date.now() - days * 86400_000).toISOString()}')`)
  })
}

export async function getChatStartupRecordsInLastSomeDays(days = 0, ds?: DataSource) {
  const _ds = await resolveDs(ds)
  const repo = _ds.getRepository(ChatStartupLog)
  return repo.findBy({
    date: Raw(alias => `DATE(${alias}) >= DATE('${new Date(Date.now() - days * 86400_000).toISOString()}')`)
  })
}

export async function getBossIdsByJobIds(jobIds: string[] = [], ds?: DataSource) {
  const _ds = await resolveDs(ds)
  const repo = _ds.getRepository(JobInfo)
  return repo.find({ where: jobIds.map(id => ({ encryptJobId: id })) })
}

export async function getJobHireStatusRecord(encryptJobId: string, ds?: DataSource) {
  const _ds = await resolveDs(ds)
  return _ds.getRepository(JobHireStatusRecord).findOne({ where: { encryptJobId } })
}
