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
  companyName: string;
}