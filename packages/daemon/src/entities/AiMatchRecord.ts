import * as typeorm from 'typeorm'
const { Entity, Column, PrimaryGeneratedColumn, Index } = typeorm

/**
 * AI 对单个职位的匹配记录。
 *
 * `matchScore` 取 0-100；模型没有给出可解析的评分时存 -1（列非空，不用 NULL
 * 混淆“没评分”和“没记录”）。`explain` / `reason` / `thinkingContent` 均为可选。
 */
@Entity('ai_match_record')
export class AiMatchRecord {
  @PrimaryGeneratedColumn()
  id: number

  /** 对应 JobInfo.encryptJobId；AI 匹配记录可能先于职位详情落库 */
  @Index('IDX_ai_match_record_encryptJobId')
  @Column()
  encryptJobId: string

  /** 报告生成时间；历史数据可能为 null */
  @Column({ nullable: true, type: 'datetime' })
  date?: Date

  @Column({ type: 'int' })
  matchScore: number

  /** 模型给出的匹配见解 */
  @Column({ nullable: true, type: 'text' })
  explain?: string

  /** 模型给出的具体理由 */
  @Column({ nullable: true, type: 'text' })
  reason?: string

  /** 深度思考内容（reasoning_content / reasoning / reasoning_details） */
  @Column({ nullable: true, type: 'text' })
  thinkingContent?: string
}
