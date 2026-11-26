import { createHash } from 'node:crypto'

/**
 * 模型登记表的主键：`SHA-256(服务商地址 + API-KEY 原文 + 模型名)`。
 *
 * 三段直接拼接、不加分隔符（按需求定义）。null/undefined 按空串参与计算，
 * 使缺少密钥的历史记录也能得到稳定哈希。
 */
export function getModelHashId(
  providerCompleteApiUrl: string | null | undefined,
  providerApiSecret: string | null | undefined,
  model: string | null | undefined
): string {
  return createHash('sha256')
    .update(`${providerCompleteApiUrl ?? ''}${providerApiSecret ?? ''}${model ?? ''}`, 'utf8')
    .digest('hex')
}
