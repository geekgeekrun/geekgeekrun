import * as typeorm from 'typeorm'
const { Entity, Column, PrimaryColumn } = typeorm

/**
 * 使用过的模型登记表。
 *
 * 主键是 `SHA-256(服务商地址 + API-KEY 原文 + 模型名)`；密钥只存脱敏值。
 * 与 `llm.json` 完全解耦——删除配置条目不会影响这里的历史行。
 */
@Entity()
export class LlmModel {
  @PrimaryColumn()
  modelHashId: string

  @Column()
  providerCompleteApiUrl: string

  @Column()
  model: string

  @Column({ nullable: true })
  providerApiSecret?: string

  @Column({ nullable: true })
  friendlyName?: string
}
