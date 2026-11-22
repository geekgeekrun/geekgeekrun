## 1. 工作经验口径

- [x] 1.1 在 `llm-job-filter.mjs` 新增 `EXPERIENCE_MATCH_RULE_TEXT`：区间相交、端点闭合、
  「2-10 年 vs 1-3 年 → 符合」「2-10 年 vs 1 年以内 → 不符合」示例、「经验不限/在校/应届」
  视为不设限制、解析不出年数区间不判不符；验证：`llm-job-filter.test.mjs` 断言常量包含
  `区间相交` / `2-10 年` / `1-3 年` / `端点` / `经验不限`
- [x] 1.2 列表 `buildListFilterMessages` 与详情 `buildDetailFilterMessages` 的 system 都接入
  同一常量；验证：两条 prompt 构造用例分别断言 `messages[0].content` 包含
  `EXPERIENCE_MATCH_RULE_TEXT`

## 2. 职位方向口径

- [x] 2.1 在 `llm-job-filter.mjs` 新增 `JOB_DIRECTION_RULE_TEXT`：职位类型/名称只是线索、
  以职位描述的实际职责与工作内容为准（技术岗位看技术栈，销售/行政/产品等非技术岗位看业务方向、
  职能范围）、类型匹配但描述指向另一方向判 `mismatch`（`jobDetail`）、偶发一次关键词不算匹配、
  描述信息不足不据此淘汰；验证：详情 prompt 用例断言 system 包含该常量及 `工作内容` /
  `非技术岗位` / `业务方向`
- [x] 2.2 详情 system 显式映射 `jobName`（职位名称）/ `positionName`（职位类型）/
  `postDescription`（职位描述）；验证：详情 prompt 用例断言三个字段名都出现在
  `JOB_DIRECTION_RULE_TEXT` 中
- [x] 2.3 列表 system MUST NOT 引入方向口径（保持粗筛，列表没有描述）；验证：列表 prompt 用例
  断言 system 不包含 `JOB_DIRECTION_RULE_TEXT`

## 3. 缓存失效

- [x] 3.1 把 `LLM_FILTER_PROMPT_VERSION` 从 2 提升到 3，并保留「改 system 正文后必须 +1」注释；
  验证：代码审阅
- [x] 3.2 确认 `ai-filter-verification-cache.mjs` 的 key 自动使用新版本（已 import 常量，无需改
  key 组成）；验证：`ai-filter-verification-cache.test.mjs` 与 `llm-job-filter-cache.test.mjs`
  共 24 例通过

## 4. 测试与留档

- [x] 4.1 定向单测：`llm-job-filter.test.mjs` 35 例通过
- [x] 4.2 在 `openspec/KNOWN-ISSUES.md` 记录 KI-45（经验区间误判）与 KI-46（方向/类型误判），
  关联本变更；验证：表格行与正文小节存在
- [x] 4.3 `openspec validate fix-ai-filter-experience-and-direction --strict` 通过
- [x] 4.4 跑 `pnpm test:unit` 全量确认无回归；验证：首轮默认 5s 超时下有 3 例超时
  （mcp entrypoint、process-identity ×2、singleton），单独重跑与 `--testTimeout=20000`
  全量均通过；随后 `pnpm test:coverage` 全量 196 个文件、2159 passed / 11 skipped 全绿，
  行覆盖率 85.47%（门槛 80%）。超时集中在依赖进程启动时刻/并发负载的既有用例，与本变更无关。
- [x] 4.5 `pnpm verify:modules` 通过；验证：631 个内部引用全部可解析
- [x] 4.6 mock 服务端复用同一套 prompt 构造器：`ai-filter-verification.test.mjs` /
  `mock-api-plugin.test.mjs` 共 15 例通过
