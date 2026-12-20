import { JobMatchMethod } from "../enums.js";

export class VChatStartupLog {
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
  bossTitle: string;
  companyName: string;
  /** 匹配方式：字符串/正则匹配 or AI 匹配；null = 迁移前或手动操作 */
  matchMethod?: JobMatchMethod;
  /** 关联的 AI 匹配记录 id */
  aiMatchRecordId?: number;
  /** AI 判定详情（非 AI 开聊或未落记录时为 null） */
  aiMatchScore?: number | null;
  aiMatchExplain?: string | null;
  aiMatchReason?: string | null;
  /** 开聊时筛选条件的规范化 JSON 原文；旧数据/无快照时为 null */
  filterConditionContent?: string | null;
}