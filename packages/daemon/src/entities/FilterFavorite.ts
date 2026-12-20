import * as typeorm from 'typeorm'
const { Entity, Column, PrimaryColumn } = typeorm

/** Prompt / 正则筛选条件的收藏；与历史分表，生命周期独立。 */
@Entity()
export class FilterFavorite {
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
