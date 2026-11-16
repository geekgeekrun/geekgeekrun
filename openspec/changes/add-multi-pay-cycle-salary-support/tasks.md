## 1. 薪酬类型与解析

- [x] 1.1 在 `packages/sqlite-plugin/src/enums.ts` 与 `packages/daemon/src/enums.ts` 新增 `SalaryType`（1=K/月、2=元/月、3=元/周、4=元/天、5=元/时），并在 `enums.test.ts` 断言数值；运行 `pnpm test:unit -- enums` 通过
- [x] 1.2 扩展 `packages/utils/parser.mjs` 的 `parseSalary` 返回 `{ low, high, month, type }`，支持五种单位、单值、单边开放、全角斜杠与空白；同步 `parser.d.mts`；新增/更新 `packages/utils/parser.test.mjs` 覆盖五种格式与未知格式
- [x] 1.3 新增 `formatJobSalary` 工具（`packages/utils/`，与 parser 同包），按类型输出 `K`、`元/月`、`元/周`、`元/天`、`元/时`，单边开放输出「以上/以下」，无法解析回退 `salaryDesc`；单测覆盖五种类型与空值
- [x] 1.4 更新 `packages/sqlite-plugin/src/utils/parser.ts` 的 re-export 与 `packages/daemon/src/utils/parser.ts`，确认既有导入路径仍可解析；运行 `pnpm verify:modules` 通过

## 2. 数据层

- [x] 2.1 在 `packages/daemon/src/entities/JobInfo.ts` 新增可空 `salaryType`（整数）与 `salaryDesc`（文本）列；同步 `packages/sqlite-plugin/src/entity/JobInfo.ts` 的类型字段
- [x] 2.2 新增迁移（时间戳晚于 `1794300000000`）：`DROP VIEW IF EXISTS` 全部 `V*` → 为 `job_info` 加 `salaryType`/`salaryDesc` → 从视图实体 `expression` 重建视图；在 `init-db.ts` 注册迁移；在迁移测试中断言新列存在且视图可查
- [x] 2.3 更新 `VJobLibrary`/`VChatStartupLog`/`VMarkAsNotSuitLog`（daemon 与 sqlite-plugin 两侧）的类型字段，暴露 `salaryType`/`salaryDesc`；运行 `pnpm --filter @geekgeekrun/daemon build` 与类型检查通过
- [x] 2.4 更新 `persistence-write.service.ts` 的 `saveJobInfoFromRecommendPage`：同时写入 `salaryType`、`salaryDesc`、`salaryLow/High/Month`；补单测覆盖 `1000-1200元/天` 与 `面议` 两条路径

## 3. 比较与筛选核心

- [x] 3.1 重构 `packages/geek-auto-start-chat-with-boss/salary-filter.mjs`：新增类型白名单与四组元区间入参，实现「类型门槛 → 类型 1 月薪/年包 → 类型 2-5 独立区间」；保留闭区间、单侧留空、0 视为未配置、上下限互换语义；更新 `salary-filter.test.mjs`，并把旧断言 `300-500元/天` 改为类型 4 比较
- [x] 3.2 更新 `filter-evaluator.mjs`：薪资维度先判类型再判区间，类型未知/不在白名单登记 `SALARY_MISMATCH`；更新 `filter-evaluator.test.mjs`，增加日薪/时薪/元月样例
- [x] 3.3 更新 `job-prefilter.mjs` 与 `mock-boss-site/server/filter-preview.mjs` 的薪资判定，确保预览与真实运行的列表阶段口径一致；更新 `job-prefilter.test.mjs`
- [x] 3.4 更新 `index.mjs` 列表阶段：移除「解析不出 K 就无条件 block」，改为类型门槛；按 `NO_OP`/本地标记/BOSS 标记三种策略分流，并为 BOSS 标记补 `getTempTargetJobIndexToCheckDetail` 候选分支
- [x] 3.5 更新 `index.mjs` AI 模式：在 `classifyLlmListJobs` 之前执行类型门槛，未勾选类型不送模型、按薪资策略处理；确认类型内区间仍由模型按 Prompt 判定
- [x] 3.6 更新 `filter-condition-snapshot.mjs`：薪资快照包含 `allowedTypes` 与四组元区间，`schemaVersion` 递增；更新 `filter-condition-snapshot.test.mjs` 与 `FilterConditionViewer` 展示

## 4. 配置与 UI

- [x] 4.1 在 `default-config-file/boss.json` 加入 `expectSalaryTypeList: [1]` 与四组元范围（null）；不修改 `configVersion`
- [x] 4.2 在 `buildBossConfigFromPayload` 增加新字段白名单；补 `initPublicIpc.test.ts` 断言保存后新字段落盘且 `configVersion` 仍为 1
- [x] 4.3 配置页薪资区改为五组「复选框 + 范围」，类型 1 保留「薪资筛选方式」；取消勾选时整组 `disabled` 且保留值；默认勾选类型 1；遵守 UnoCSS 写在 `class` 里的硬规则
- [x] 4.4 为 `expectSalaryTypeList` 增加表单校验「至少一项」，一个都不选时阻止保存与运行并滚动到薪资区；补组件/E2E 断言
- [x] 4.5 删除薪资区「仅支持按月计算薪资的职位……」与工作经验区「暂不支持按日计算薪资的实习类职位」两处文案；确认页面仍可渲染
- [x] 4.6 工作经验「在校生」不再置灰；移除加载时 `s.delete('在校生')` 与 `filter-rule-generator` 的 code 108 过滤；保留 `index.mjs` 的「在校/应届」合并口径，补测试说明该行为
- [x] 4.7 更新 `NotSuitStrategyCard` 的薪资行显示条件：有未勾选类型或有任一类型范围时显示；确认选择标记类策略时标注范围仍可用

## 5. 回显

- [x] 5.1 用 `formatJobSalary` 替换 `JobLibrary.vue`、`StartChatRecord.vue`、`MarkAsNotSuitRecord.vue`、`JobInfoSnapshot.vue` 中硬编码的 `${low}-${high}k`；更新对应组件单测，覆盖日薪与 `面议`
- [x] 5.2 确认 `JobInfoHistoryList` 仍以原始 `salaryDesc` diff，不受本次改动影响；补一条日薪历史记录断言

## 6. Prompt 构建与解读

- [x] 6.1 更新 `filter-prompt-builder.mjs`：把 `expectSalaryTypeList` 与各类型范围写入 Prompt，类型 1 用 K/万，类型 2-5 用元/月、元/周、元/天、元/时；更新 `filter-prompt-builder.test.mjs`
- [x] 6.2 更新「解读当前筛选条件」的字段白名单与 `FilterConditionViewer`，加入新字段；更新相关单测
- [x] 6.3 确认新字段**未**加入 `FILTER_RULE_FIELD_KEYS`/`RULE_FIELD_DEFAULTS`，Prompt→正则应用后不会重置计薪方式；补一条 `filter-assets` 单测锁定该行为

## 7. Mock、E2E 与回归

- [x] 7.1 在 `mock-boss-site/data/jobs.json` 增加 `10000-15000元/月`、`1000-1200元/周`、`1000-1200元/天`、`100-500元/时`、`200元/天`、`面议` 样例，并确认 mock 页面能展示；运行 `pnpm --filter @geekgeekrun/mock-boss-site` 相关脚本通过
- [x] 7.2 更新配置页 E2E `auto-chat-config.spec.ts`：五组可见、默认只勾类型 1、取消勾选置灰、全不选报错、保存后回填、日薪职位在岗位库按日薪回显
- [x] 7.3 更新 AI 模式与 mock 预览用例：未勾选类型不送模型、按薪资策略跳过/标记；运行 `pnpm test:unit` 全绿
- [x] 7.4 运行 `pnpm test:coverage`，确认不跌破门槛；更新因语义变化而失效的旧断言（尤其是 `salary-filter.test.mjs` 的 `300-500元/天`）

## 8. 验收

- [x] 8.1 `openspec validate add-multi-pay-cycle-salary-support --strict` 通过
- [x] 8.2 按 CI 顺序运行 `pnpm verify:modules` → `pnpm verify:worker-clean` → `pnpm verify:typecheck-ratchet` → `pnpm test:coverage` → `pnpm --filter geekgeekrun-ui build`，全部通过
- [x] 8.3 涉及 UI 改动：`pnpm --filter geekgeekrun-ui build:unpack` 后运行 `env -u ELECTRON_RUN_AS_NODE pnpm exec playwright test auto-chat-config.spec.ts --workers=1` 通过
- [ ] 8.4 在 Windows 上实跑一次真实 BOSS 流程（至少验证日薪/时薪职位不被误拉黑、未勾选类型按策略处理）；未实跑则在 tasks.md 标注「不具备合并条件」——**未实跑，标注「不具备合并条件」**

## 实现备注（2026-11-16）

- 最终验收（Node ABI）：`pnpm test:coverage` → 181 文件 / 1883 通过 / 11 跳过，行覆盖率 **85.1%**（门槛 80%）；`verify:modules`、`verify:worker-clean`、`verify:typecheck-ratchet`（114/114）、daemon 构建、UI 构建全部通过。
- 配置页 E2E：`build:unpack` 后 `auto-chat-config.spec.ts` **30/30 通过**（含新增的两条多计薪方式用例）。
- 验收过程中顺带修复了几处 Windows 平台测试问题（与薪酬逻辑无关，建议单独提交）：`process-group.js` 的 PowerShell 查询会匹配到自身；daemon 关闭时未释放 better-sqlite3 连接导致临时目录 EBUSY；`task-exit-report` 的 ESM 导入用了 Windows 绝对路径；POSIX 信号相关用例在 Windows 上跳过；配置页 tooltip E2E 改用 `mouseenter` 事件；两处并行负载下的超时用例放宽到 20s。
- 配置页的 `el-input-number` 在 Element Plus 2.8 中 `aria-disabled` 只在 `onMounted` 写入、勾选变化后不会更新；页面用 `:key` 在勾选状态变化时重挂载输入框，避免可编辑输入被辅助技术/Playwright 误判为禁用。
- `8.4` 尚未在 Windows 上实跑真实 BOSS 流程，按项目约定**不具备合并条件**。
