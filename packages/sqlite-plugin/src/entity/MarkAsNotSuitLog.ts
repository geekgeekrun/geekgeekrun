import { JobMatchMethod, JobSource, MarkAsNotSuitOp, MarkAsNotSuitReason } from "../enums.js";
import { ChatStartupFrom } from "./ChatStartupLog.js";
export class MarkAsNotSuitLog {
  id: number;
  encryptJobId: string;
  encryptCurrentUserId: string;
  date: Date;
  markFrom?: ChatStartupFrom;
  markReason?: MarkAsNotSuitReason
  markOp?: MarkAsNotSuitOp
  extInfo?: string
  autoStartupChatRecordId?: number;
  jobSource?: JobSource;
  /** JSON 数组（MarkAsNotSuitReason[]） */
  notSuitReasons?: string;
  filterConditionSnapshotId?: string;
  matchMethod?: JobMatchMethod;
  aiMatchRecordId?: number;
}