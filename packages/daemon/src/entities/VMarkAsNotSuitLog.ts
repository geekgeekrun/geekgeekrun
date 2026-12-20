import * as typeorm from 'typeorm';
import { ChatStartupFrom } from "./ChatStartupLog.js";
import { JobMatchMethod, MarkAsNotSuitReason } from "../enums.js";
const { ViewEntity, ViewColumn } = typeorm;
@ViewEntity({
  expression: `SELECT
    job_info.*,
    user_info.name as userName,
    mark_as_not_suit_log.date,
    mark_as_not_suit_log.markFrom,
    mark_as_not_suit_log.markReason,
    mark_as_not_suit_log.extInfo,
    mark_as_not_suit_log.notSuitReasons,
    mark_as_not_suit_log.filterConditionSnapshotId,
    mark_as_not_suit_log.matchMethod,
    mark_as_not_suit_log.aiMatchRecordId,
    ai_match_record.matchScore AS aiMatchScore,
    ai_match_record.explain AS aiMatchExplain,
    ai_match_record.reason AS aiMatchReason,
    filter_condition_snapshot.content AS filterConditionContent,
    boss_info.name AS bossName,
    company_info.name AS companyName
  FROM
    mark_as_not_suit_log
    LEFT JOIN job_info ON mark_as_not_suit_log.encryptJobId = job_info.encryptJobId
    LEFT JOIN user_info ON mark_as_not_suit_log.encryptCurrentUserId = user_info.encryptUserId
    LEFT JOIN boss_info ON boss_info.encryptBossId = job_info.encryptBossId
    LEFT JOIN company_info ON company_info.encryptCompanyId = job_info.encryptCompanyId
    LEFT JOIN filter_condition_snapshot ON filter_condition_snapshot.id = mark_as_not_suit_log.filterConditionSnapshotId
    LEFT JOIN ai_match_record ON ai_match_record.id = mark_as_not_suit_log.aiMatchRecordId
    `,
})
export class VMarkAsNotSuitLog {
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
  bossName: string;

  @ViewColumn()
  markFrom: ChatStartupFrom;

  @ViewColumn()
  markReason: MarkAsNotSuitReason;

  @ViewColumn()
  extInfo: string;

  /** JSON 数组（MarkAsNotSuitReason[]），null = 旧数据 */
  @ViewColumn()
  notSuitReasons?: string;

  @ViewColumn()
  filterConditionSnapshotId?: string;

  @ViewColumn()
  matchMethod?: JobMatchMethod;

  @ViewColumn()
  aiMatchRecordId?: number;

  /** AI 判定详情（来自 ai_match_record）；非 AI 标记或未落记录时为 null */
  @ViewColumn()
  aiMatchScore?: number | null;

  @ViewColumn()
  aiMatchExplain?: string | null;

  @ViewColumn()
  aiMatchReason?: string | null;

  /** 快照的规范化 JSON 原文；旧数据/无快照时为 null */
  @ViewColumn()
  filterConditionContent?: string;

  @ViewColumn()
  companyName: string;
}
