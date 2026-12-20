import * as typeorm from 'typeorm'
const { Entity, Column, PrimaryColumn } = typeorm

/**
 * Prompt / 正则筛选条件的历史记录。
 *
 * 与收藏分表：历史会被频繁刷新/清理，收藏是用户明确保留的内容；删除历史
 * 不能影响收藏。`content` 对 prompt 是原文，对 regex 是规范化 JSON。
 */
@Entity()
export class FilterHistory {
  /** sha256(kind + '\n' + canonicalContent) */
  @PrimaryColumn()
  id: string

  @Column()
  kind: string

  @Column({ type: 'text' })
  content: string

  @Column({ type: 'datetime' })
  createdAt: Date

  @Column({ type: 'datetime' })
  updatedAt: Date

  @Column({ type: 'datetime' })
  lastUsedAt: Date
}
