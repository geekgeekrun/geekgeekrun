import * as typeorm from 'typeorm'
const { Entity, Column, PrimaryColumn } = typeorm

/**
 * 筛选条件快照。
 *
 * 为什么单独一张表：一次自动开聊里同一份筛选条件会被用在成百上千次
 * 「标记不合适」上，把整份 JSON 重复写进每条 mark 记录既浪费空间，也让
 * 「同一份条件」无法被识别。这里按内容的 sha256 去重，mark 记录只存 id。
 *
 * `content` 是**规范化 JSON**（对象键递归排序），因此语义相同、键序不同的
 * 配置会落到同一个 id 上。
 */
@Entity()
export class FilterConditionSnapshot {
  /** sha256(canonicalJson(content)) */
  @PrimaryColumn()
  id: string

  @Column({ type: 'text' })
  content: string

  @Column({ type: 'datetime' })
  createdAt: Date
}
