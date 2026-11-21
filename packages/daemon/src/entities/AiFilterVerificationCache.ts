import * as typeorm from 'typeorm'
const { Entity, Column, PrimaryGeneratedColumn, Index } = typeorm

/**
 * AI 职位筛选验证结果的缓存。
 *
 * 内容寻址：`cacheKey` 由阶段、模型、Prompt 与职位可见字段算出，任一变化都会
 * 得到新 key。表内只保存规范化判定，不保存模型思考内容或任何凭据。
 * `lastUsedAt` 同时承担 LRU 与过期清理依据。
 */
@Entity('ai_filter_verification_cache')
export class AiFilterVerificationCache {
  @PrimaryGeneratedColumn()
  id: number

  @Index('IDX_ai_filter_verification_cache_key', { unique: true })
  @Column()
  cacheKey: string

  @Column()
  stage: string

  @Column()
  promptHash: string

  @Column()
  model: string

  @Column({ nullable: true })
  encryptJobId?: string

  @Column()
  jobHash: string

  @Column({ type: 'text' })
  decisionJson: string

  @Column({ type: 'datetime' })
  createdAt: Date

  @Index('IDX_ai_filter_verification_cache_lastUsedAt')
  @Column({ type: 'datetime' })
  lastUsedAt: Date

  @Column({ type: 'int', default: 0 })
  useCount: number
}
