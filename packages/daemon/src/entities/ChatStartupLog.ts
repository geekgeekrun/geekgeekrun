import { JobSource } from "../enums.js";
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
}
