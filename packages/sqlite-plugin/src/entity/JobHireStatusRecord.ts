import { JobHireStatus } from "../enums.js";
export class JobHireStatusRecord {
  encryptJobId: string;
  hireStatus: JobHireStatus;
  lastSeenDate: Date;
}