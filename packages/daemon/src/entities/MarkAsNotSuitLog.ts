import { JobMatchMethod, JobSource, MarkAsNotSuitOp, MarkAsNotSuitReason } from "../enums.js";
import * as typeorm from 'typeorm';
import { ChatStartupFrom } from "./ChatStartupLog.js";
const { Entity, Column, PrimaryGeneratedColumn } = typeorm

@Entity()
export class MarkAsNotSuitLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  encryptJobId: string;

  @Column()
  encryptCurrentUserId: string;

  @Column({ type: 'datetime' })
  date: Date;

  @Column({
    nullable: true,
    type: 'int'
  })
  markFrom?: ChatStartupFrom;

  @Column({
    nullable: true,
    type: 'int'
  })
  markReason?: MarkAsNotSuitReason

  @Column({
    nullable: true,
    type: 'int'
  })
  markOp?: MarkAsNotSuitOp

  @Column({
    nullable: true
  })
  extInfo?: string

  @Column({
    nullable: true
  })
  autoStartupChatRecordId?: number;

  @Column({
    nullable: true,
    type: 'int'
  })
  jobSource?: JobSource;

  /**
   * 本次命中的**全部**不合适原因（JSON 数组，元素为 MarkAsNotSuitReason）。
   * `markReason` 仍保留为「实际执行标记时选中的主原因」，供旧查询/旧数据兼容。
   */
  @Column({
    nullable: true,
    type: 'varchar'
  })
  notSuitReasons?: string;

  /** 指向 filter_condition_snapshot.id；null 表示旧数据或未采集条件 */
  @Column({
    nullable: true,
    type: 'varchar'
  })
  filterConditionSnapshotId?: string;

  /** 这次标记是字符串/正则匹配还是 AI 匹配判定的；旧数据为 null */
  @Column({
    nullable: true,
    type: 'int'
  })
  matchMethod?: JobMatchMethod;

  /** 指向 ai_match_record.id；正则匹配或旧数据为 null */
  @Column({
    nullable: true,
    type: 'int'
  })
  aiMatchRecordId?: number;
}
