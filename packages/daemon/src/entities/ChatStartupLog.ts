import { JobMatchMethod, JobSource } from "../enums.js";
import * as typeorm from 'typeorm';
const { Entity, Column, PrimaryGeneratedColumn } = typeorm

export enum ChatStartupFrom {
  AutoFromRecommendList = 0,
  ManuallyFromRecommendList = 1
}

@Entity()
export class ChatStartupLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  encryptJobId: string;

  @Column()
  encryptCurrentUserId: string;

  @Column({ type: 'datetime' })
  date: Date;

  @Column({ nullable: true, type: 'int' })
  chatStartupFrom?: ChatStartupFrom;

  @Column({ nullable: true })
  autoStartupChatRecordId?: number;

  @Column({ nullable: true, type: 'int' })
  jobSource?: JobSource;

  /** 这次开聊是字符串/正则匹配还是 AI 匹配放行的；旧数据为 null */
  @Column({ nullable: true, type: 'int' })
  matchMethod?: JobMatchMethod;

  /** 指向 ai_match_record.id；正则匹配或旧数据为 null */
  @Column({ nullable: true, type: 'int' })
  aiMatchRecordId?: number;

  /** 指向 filter_condition_snapshot.id；null 表示旧数据或未采集条件 */
  @Column({ nullable: true, type: 'varchar' })
  filterConditionSnapshotId?: string;
}
