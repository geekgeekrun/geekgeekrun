import { ChatStartupFrom } from "./ChatStartupLog.js";
import { JobMatchMethod, MarkAsNotSuitReason } from "../enums.js";
export class VMarkAsNotSuitLog {
  encryptJobId: number;
  jobName: string;
  positionName: string;
  salaryLow: number | null;
  salaryHigh: number | null;
  salaryMonth: number | null;
  salaryType: number | null;
  salaryDesc: string | null;
  experienceName: number | null;
  publishDate: Date | null;
  degreeName: string;
  address?: string;
  description: string;
  userName: string;
  date: string;
  bossName: string;
  markFrom: ChatStartupFrom;
  markReason: MarkAsNotSuitReason;
  extInfo: string;
  /** JSON 数组（MarkAsNotSuitReason[]），null/undefined = 旧数据 */
  notSuitReasons?: string;
  filterConditionSnapshotId?: string;
  /** 标记时筛选条件的规范化 JSON 原文 */
  filterConditionContent?: string;
  companyName: string;
  /** 匹配方式：字符串/正则匹配 or AI 匹配；null = 迁移前或手动操作 */
  matchMethod?: JobMatchMethod;
  /** 关联的 AI 匹配记录 id */
  aiMatchRecordId?: number;
  /** AI 判定详情（非 AI 标记或未落记录时为 null） */
  aiMatchScore?: number | null;
  aiMatchExplain?: string | null;
  aiMatchReason?: string | null;
}