import { JobSource, MarkAsNotSuitOp, MarkAsNotSuitReason } from "../enums.js";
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
}
