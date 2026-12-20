import { JobHireStatus } from "../enums.js";
import * as typeorm from 'typeorm';
const { Entity, Column, PrimaryColumn } = typeorm;

@Entity()
export class JobHireStatusRecord {
  @PrimaryColumn()
  encryptJobId: string;

  @Column({ type: 'int' })
  hireStatus: JobHireStatus;

  @Column({ type: 'datetime' })
  lastSeenDate: Date;
}
