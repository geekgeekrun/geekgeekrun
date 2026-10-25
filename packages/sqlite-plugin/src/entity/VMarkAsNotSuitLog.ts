import { ChatStartupFrom } from "./ChatStartupLog.js";
import { MarkAsNotSuitReason } from "../enums.js";
export class VMarkAsNotSuitLog {
  encryptJobId: number;
  jobName: string;
  positionName: string;
  salaryLow: number | null;
  salaryHigh: number | null;
  salaryMonth: number | null;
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
}