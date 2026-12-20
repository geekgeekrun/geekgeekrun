import * as typeorm from 'typeorm'
const { ViewEntity, ViewColumn } = typeorm

/**
 * 用量记录 + 模型登记表的只读宽表。
 *
 * 显式列出用量列，模型维度列一律取自 `llm_model`，不选用量表上的三列旧字段
 * （它们是降级兼容残留，可能出现同名重复列）。
 */
@ViewEntity({
  expression: `SELECT
    llm_model_usage_record.id,
    llm_model_usage_record.completionTokens,
    llm_model_usage_record.promptTokens,
    llm_model_usage_record.promptCacheHitTokens,
    llm_model_usage_record.promptCacheMissTokens,
    llm_model_usage_record.totalTokens,
    llm_model_usage_record.requestStartTime,
    llm_model_usage_record.requestEndTime,
    llm_model_usage_record.hasError,
    llm_model_usage_record.errorMessage,
    llm_model_usage_record.requestScene,
    llm_model_usage_record.modelHashId,
    llm_model.providerCompleteApiUrl AS providerCompleteApiUrl,
    llm_model.model AS model,
    llm_model.providerApiSecret AS providerApiSecret,
    llm_model.friendlyName AS friendlyName
  FROM
    llm_model_usage_record
    LEFT JOIN llm_model ON llm_model.modelHashId = llm_model_usage_record.modelHashId
    `,
})
export class VLlmModelUsageRecord {
  @ViewColumn()
  id: number

  @ViewColumn()
  completionTokens: number | null

  @ViewColumn()
  promptTokens: number | null

  @ViewColumn()
  promptCacheHitTokens: number | null

  @ViewColumn()
  promptCacheMissTokens: number | null

  @ViewColumn()
  totalTokens: number | null

  @ViewColumn()
  requestStartTime: string

  @ViewColumn()
  requestEndTime: string | null

  @ViewColumn()
  hasError: boolean

  @ViewColumn()
  errorMessage: string

  @ViewColumn()
  requestScene: number | null

  @ViewColumn()
  modelHashId: string | null

  @ViewColumn()
  providerCompleteApiUrl: string | null

  @ViewColumn()
  model: string | null

  @ViewColumn()
  providerApiSecret: string | null

  @ViewColumn()
  friendlyName: string | null
}
