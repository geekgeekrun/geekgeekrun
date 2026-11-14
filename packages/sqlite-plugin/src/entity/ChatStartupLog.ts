import { JobMatchMethod, JobSource } from "../enums.js";
export enum ChatStartupFrom {
  AutoFromRecommendList = null,
  ManuallyFromRecommendList = 1
}
export class ChatStartupLog {
  id: number;
  encryptJobId: string;
  encryptCurrentUserId: string;
  date: Date;
  chatStartupFrom?: ChatStartupFrom;
  autoStartupChatRecordId?: number;
  jobSource?: JobSource;
  matchMethod?: JobMatchMethod;
  aiMatchRecordId?: number;
  filterConditionSnapshotId?: string;
}