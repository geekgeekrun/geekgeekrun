/**
 * AI 职位筛选列表阶段的批次大小。
 *
 * 独立成无依赖模块：worker、主进程（保存归一化）与渲染层（配置页输入）
 * 都要用同一份「无效按 15」的取值逻辑；`llm-job-filter-cache.mjs` 会引入
 * `node:crypto` 等 Node 专属依赖，不能进渲染层 bundle，因此拆到这里。
 */

/** 列表阶段单次请求的职位上限。 */
export const DEFAULT_LLM_LIST_BATCH_SIZE = 15

/**
 * 配置页「每次分析职位数」的统一取值：非正整数、非整数或缺失一律回落默认 15。
 *
 * 配置页加载/保存、worker 启动读取都走这里，避免三处各写一份「无效按 15」。
 */
export function normalizeJobFilterListBatchSize(value) {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : DEFAULT_LLM_LIST_BATCH_SIZE
}
