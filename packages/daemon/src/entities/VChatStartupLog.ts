import * as typeorm from 'typeorm';
import { JobMatchMethod } from '../enums.js';
const { ViewEntity, ViewColumn } = typeorm;
@ViewEntity({
  expression: `SELECT
    job_info.*,
    user_info.name as userName,
    chat_startup_log.date,
    chat_startup_log.matchMethod,
    chat_startup_log.aiMatchRecordId,
    ai_match_record.matchScore AS aiMatchScore,
    ai_match_record.explain AS aiMatchExplain,
    ai_match_record.reason AS aiMatchReason,
    filter_condition_snapshot.content AS filterConditionContent,
    boss_info.name AS bossName,
    boss_info.title AS bossTitle,
    company_info.name AS companyName
  FROM
    chat_startup_log
    LEFT JOIN job_info ON chat_startup_log.encryptJobId = job_info.encryptJobId
    LEFT JOIN user_info ON chat_startup_log.encryptCurrentUserId = user_info.encryptUserId
    LEFT JOIN boss_info ON boss_info.encryptBossId = job_info.encryptBossId
    LEFT JOIN company_info ON company_info.encryptCompanyId = job_info.encryptCompanyId
    LEFT JOIN ai_match_record ON ai_match_record.id = chat_startup_log.aiMatchRecordId
    LEFT JOIN filter_condition_snapshot ON filter_condition_snapshot.id = chat_startup_log.filterConditionSnapshotId
    `,
})
export class VChatStartupLog {
  @ViewColumn()
  encryptJobId: number;

  @ViewColumn()
  jobName: string;

  @ViewColumn()
  positionName: string;

  @ViewColumn()
  salaryLow: number | null;

  @ViewColumn()
  salaryHigh: number | null;

  @ViewColumn()
  salaryMonth: number | null;

  @ViewColumn()
  salaryType: number | null;

  @ViewColumn()
  salaryDesc: string | null;

  @ViewColumn()
  experienceName: number | null;

  @ViewColumn()
  publishDate: Date | null;

  @ViewColumn()
  degreeName: string;

  @ViewColumn()
  address?: string;

  @ViewColumn()
  description: string;

  @ViewColumn()
  userName: string;

  @ViewColumn()
  date: string;

  @ViewColumn()
  matchMethod?: JobMatchMethod;

  @ViewColumn()
  aiMatchRecordId?: number;

  /** AI 判定详情（来自 ai_match_record）；非 AI 开聊或未落记录时为 null */
  @ViewColumn()
  aiMatchScore?: number | null;

  @ViewColumn()
  aiMatchExplain?: string | null;

  @ViewColumn()
  aiMatchReason?: string | null;

  /** 开聊时筛选条件的规范化 JSON 原文；旧数据/无快照时为 null */
  @ViewColumn()
  filterConditionContent?: string | null;

  @ViewColumn()
  bossName: string;

  @ViewColumn()
  bossTitle: string;

  @ViewColumn()
  companyName: string;
}
