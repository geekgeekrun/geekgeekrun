export class JobInfo {
  encryptJobId: string;
  jobName: string;
  positionName: string;
  salaryLow?: number;
  salaryHigh?: number;
  salaryMonth?: number;
  /** 页面薪酬文案的计时方式；null = 历史数据或无法归类 */
  salaryType?: number;
  /** 页面原始薪酬文案，供无法解析时回显 */
  salaryDesc?: string;
  experienceName: string;
  publishDate?: Date;
  degreeName?: string;
  address?: string;
  description: string;
  encryptBossId: string;
  encryptCompanyId: string;
}