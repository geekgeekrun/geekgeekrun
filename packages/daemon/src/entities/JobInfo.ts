import * as typeorm from 'typeorm';
const { Entity, Column, PrimaryColumn } = typeorm

@Entity()
export class JobInfo {
  @PrimaryColumn()
  encryptJobId: string;

  @Column()
  jobName: string;

  @Column()
  positionName: string;

  @Column({
    nullable: true
  })
  salaryLow?: number;

  @Column({
    nullable: true
  })
  salaryHigh?: number;

  @Column({
    nullable: true
  })
  salaryMonth?: number;

  /** 页面薪酬文案的计时方式；null = 历史数据或无法归类 */
  @Column({
    nullable: true
  })
  salaryType?: number;

  /** 页面原始薪酬文案，供无法解析时回显 */
  @Column({
    nullable: true
  })
  salaryDesc?: string;

  @Column()
  experienceName: string;

  @Column({
    nullable: true,
    type: 'datetime'
  })
  publishDate?: Date;

  @Column({
    nullable: true
  })
  degreeName?: string;

  @Column({
    nullable: true
  })
  address?: string;

  @Column()
  description: string;

  @Column()
  encryptBossId: string;

  @Column()
  encryptCompanyId: string;
}
