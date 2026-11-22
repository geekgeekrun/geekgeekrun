## 1. 薪酬类型与解析

- [x] 1.1 在 `packages/sqlite-plugin/src/enums.ts` 与 `packages/daemon/src/enums.ts` 新增 `SalaryType`（1=K/月、2=元/月、3=元/周、4=元/天、5=元/时），并在 `enums.test.ts` 断言数值；运行 `pnpm test:unit -- enums` 通过
- [x] 1.2 扩展 `packages/utils/parser.mjs` 的 `parseSalary` 返回 `{ low, high, month, type }`，支持五种单位、只接受双端区间、全角斜杠与空白；单值/单边开放返回未知；同步 `parser.d.mts`；更新 `packages/utils/parser.test.mjs`
- [x] 1.3 新增 `formatJobSalary` 工具（`packages/utils/`，与 parser 同包），按类型输出 `K`、`元/月`、`元/周`、`元/天`、`元/时`，数值不完整或未知时回退 `salaryDesc`；单测覆盖五种类型与空值
- [x] 1.4 更新 `packages/sqlite-plugin/src/utils/parser.ts` 的 re-export 与 `packages/daemon/src/utils/parser.ts`，确认既有导入路径仍可解析；运行 `pnpm verify:modules` 通过

## 2. 数据层

- [x] 2.1 在 `packages/daemon/src/entities/JobInfo.ts` 新增可空 `salaryType`（整数）与 `salaryDesc`（文本）列；同步 `packages/sqlite-plugin/src/entity/JobInfo.ts` 的类型字段
- [x] 2.2 新增迁移（时间戳晚于 `1794300000000`）：`DROP VIEW IF EXISTS` 全部 `V*` → 为 `job_info` 加 `salaryType`/`salaryDesc` → 从视图实体 `expression` 重建视图；在 `init-db.ts` 注册迁移；在迁移测试中断言新列存在且视图可查
- [x] 2.3 更新 `VJobLibrary`/`VChatStartupLog`/`VMarkAsNotSuitLog`（daemon 与 sqlite-plugin 两侧）的类型字段，暴露 `salaryType`/`salaryDesc`；运行 `pnpm --filter @geekgeekrun/daemon build` 与类型检查通过
- [x] 2.4 更新 `persistence-write.service.ts` 的 `saveJobInfoFromRecommendPage`：同时写入 `salaryType`、`salaryDesc`、`salaryLow/High/Month`；补单测覆盖 `1000-1200元/天` 路径

## 3. 比较与筛选核心

- [x] 3.1 重构 `packages/geek-auto-start-chat-with-boss/salary-filter.mjs`：新增类型白名单与四组元区间入参，实现「类型门槛 → 类型 1 月薪/年包 → 类型 2-5 独立区间」；保留闭区间、单侧留空、0 视为未配置、上下限互换语义；更新 `salary-filter.test.mjs`，并把旧断言 `300-500元/天` 改为类型 4 比较
- [x] 3.2 更新 `filter-evaluator.mjs`：已知类型不在白名单登记 `SALARY_MISMATCH`；更新 `filter-evaluator.test.mjs`
- [x] 3.3 更新 `job-prefilter.mjs` 与 `mock-boss-site/server/filter-preview.mjs`：已知类型门槛 + 未知类型仅在填写范围时跳过；更新 `job-prefilter.test.mjs`
- [x] 3.4 更新 `index.mjs` 列表阶段：已知类型按 `NO_OP`/本地标记/BOSS 标记分流；类型未知且有期望范围时直接 block 且不标记，无范围时放行
- [x] 3.5 更新 `index.mjs` AI 模式：移除本地薪资类型门槛，所有职位连同 `salaryDesc` 交给模型，由 Prompt 判断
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

- [x] 5.1 用 `formatJobSalary` 替换 `JobLibrary.vue`、`StartChatRecord.vue`、`MarkAsNotSuitRecord.vue`、`JobInfoSnapshot.vue` 中硬编码的 `${low}-${high}k`；更新对应组件单测，覆盖日薪与元制薪资
- [x] 5.2 确认 `JobInfoHistoryList` 仍以原始 `salaryDesc` diff，不受本次改动影响；补一条日薪历史记录断言

## 6. Prompt 构建与解读

- [x] 6.1 更新 `filter-prompt-builder.mjs`：把 `expectSalaryTypeList` 与各类型范围写入 Prompt，类型 1 用 K/万，类型 2-5 用元/月、元/周、元/天、元/时；更新 `filter-prompt-builder.test.mjs`
- [x] 6.2 更新「解读当前筛选条件」的字段白名单与 `FilterConditionViewer`，加入新字段；更新相关单测
- [x] 6.3 把新字段加入 `FILTER_RULE_FIELD_KEYS`/`RULE_FIELD_DEFAULTS`，并更新 `filter-assets` 单测为“生成结果包含并重置新字段”

## 7. Mock、E2E 与回归

- [x] 7.1 `mock-boss-site` 的预览契约覆盖 `10000-15000元/月`、`1000-1200元/周`、`1000-1200元/天`、`100-500元/时`；`data/jobs.json` 不加入合成示例，改为从真实数据库随机抽取 12 条真实职位；运行 `pnpm --filter @geekgeekrun/mock-boss-site` 相关脚本通过
- [x] 7.2 更新配置页 E2E `auto-chat-config.spec.ts`：五组可见、默认只勾类型 1、取消勾选置灰、全不选报错、保存后回填、日薪职位在岗位库按日薪回显
- [x] 7.3 更新 AI 模式与 mock 预览用例：未勾选类型不送模型、按薪资策略跳过/标记；运行 `pnpm test:unit` 全绿
- [x] 7.4 运行 `pnpm test:coverage`，确认不跌破门槛；更新因语义变化而失效的旧断言（尤其是 `salary-filter.test.mjs` 的 `300-500元/天`）

## 8. 验收

- [x] 8.1 `openspec validate add-multi-pay-cycle-salary-support --strict` 通过
- [x] 8.2 按 CI 顺序运行 `pnpm verify:modules` → `pnpm verify:worker-clean` → `pnpm verify:typecheck-ratchet` → `pnpm test:coverage` → `pnpm --filter geekgeekrun-ui build`，全部通过
- [x] 8.3 涉及 UI 改动：`pnpm --filter geekgeekrun-ui build:unpack` 后运行 `env -u ELECTRON_RUN_AS_NODE pnpm exec playwright test auto-chat-config.spec.ts --workers=1` 通过
- [x] 8.4 在 Windows 上实跑一次真实 BOSS 流程（至少验证日薪/时薪职位不被误拉黑、未勾选类型按策略处理）。
  > **用户于 2026-11-22 明确同意不实跑真实 BOSS**，以既有 mock 正则 E2E 覆盖计薪类型门槛与策略；
  > 真实站点部分豁免。
  > 验证（2026-11-22，标准打包产物 + mock BOSS 站点，全部 passed）：
  > - `mock-auto-chat-negative.spec.ts`：已知类型不在白名单 + BOSS 标记策略（2.3m）；
  >   同时勾选元/月与元/天按各自区间（28s）；本地标记策略不在 mock BOSS 标记（38s）。
  > - `mock-auto-chat.spec.ts`：按元/天筛选（28s）、按元/时筛选（55s）。
  > 覆盖类型白名单、未勾选类型的三种策略、日薪/时薪不被误拉黑；**未在真实 BOSS 站点实跑**。

## 实现备注（2026-11-17 修订）

- BOSS 薪酬没有面议；已删除未知薪酬的列表跳过与标记语义。
- 解析与回显只接受双端区间；单值、`以上/以下` 已删除。
- AI 模式移除本地薪资拦截：所有职位连同 `salaryDesc` 交给模型，由 Prompt 判断。
- Prompt→正则生成器与 Prompt 向导同步五类计薪方式：新字段进入生成/重置集合，生成器提示词、示例、校验、预览与向导 UI 均已覆盖。
- 最终验收：`pnpm test:coverage` → 181 文件 / 1893 通过 / 11 跳过，行覆盖率 85.17%；配置页 E2E 30/30；静态门槛与 daemon/UI 构建全部通过。
- `8.4`：用户于 2026-11-22 同意豁免真实 BOSS 实跑，以 mock 正则 E2E 覆盖类型门槛与策略；
  该变更据此归档（真实站点部分未验证）。
- 2026-11-17 人工调整：薪资区五组宽 400px；类型 `1` 的「薪资筛选方式」独占一行放在复选框下方；范围输入框占位改为「不限」，中间用 `-` 分隔并等分剩余宽度；类型 `1` 的后缀单位显示「千元」/「万元」。
- 2026-11-17 表格修复：年包换算表位于 `el-checkbox-group` 内会继承 `font-size: 0`，容器显式 `font-size: 12px`，表格 `flex-1` 等分宽度；E2E 断言表头/数据行可见且宽高不塌陷。
- 2026-11-17 移除 mock jobs.json 中 `mock-job-9001`~`9006` 六个多计薪方式示例岗位：它们会显示在「测试筛选条件 / 模拟运行」页面，按用户要求不展示；对应解析/筛选由单测与预览契约覆盖。
- 2026-11-17 真实 mock 职位：从数据库按元/月、元/周、元/天、元/时各抽 3 条真实职位写入 `jobs.json`（共 12 条），保留真实职位名/公司/薪资/地址/描述，不使用「示例公司」假数据。
- 2026-11-17 真实 mock 职位脱敏：职位/招聘者/公司/地址 id 换 `mock-*`，招聘者统一「招聘者」；**职位描述原样保留、经纬度保留**，公司名/地址/职位名保留；共 12 条。原文与经纬度从 `~/.geekgeekrun/storage/public.db` 的 `job_info_change_log` 最新快照恢复，`~/.geekgeekrun - 1` 与 `~/.geekgeekrun - 0` 未命中这 12 个 job id。
- 2026-11-18 原有 50 条恢复：三个运行时库的 `job_info_change_log` 只能匹配 1 条原有职位；其余 49 条历史快照不存在，已用三个库的 154 条完整职位重填（30 前端 + 20 其他），保留指定 12 条；`job-source.mjs`/`generate-initial-jobs.mjs` 同步取消描述脱敏与经纬度丢弃。
- 2026-11-18 mock 数据源回退：DB 不存在、读取失败或没有可用职位时，`auto` 回退 `jobs.json`，`db` 模式报错；`MOCK_JOBS_MIN_COUNT` 默认 1（只要有职位就用库），调高后才按最小条数回退；README 同步。
- 2026-11-18 回写测试场景：主流程多类型/负向区间/组合条件/本地与 BOSS 标记、年包调用层、AI 五种薪资、旧库旧视图迁移、chat/mark 视图行、配置页总包换算、数据页类型 2/3/5、向导多类型与禁用交互、生成器五类、在校生可选 E2E。
- 2026-11-18 工作经验特殊匹配：在校生 -> `x天/周 x个月`，应届生 -> `在校/应届`，其它按字面；统一用于 evaluator、worker、预览，并补单测/预览契约/E2E。
- 2026-11-18 修正：BOSS 薪酬没有面议；已删除面议/薪资无法解析的专用分支、原因码、测试数据与 mock 案例，并在 CLAUDE.md 与 specs 记录该结论。
- 配置页的 `el-input-number` 在 Element Plus 2.8 中 `aria-disabled` 只在 `onMounted` 写入；配置页与向导都用 `:key` 在勾选状态变化时重挂载输入框。

## 归档前置（2026-11-22 补记）

- [x] 与 `add-prompt-and-filter-tooling` 合并 `data-persistence` 的「实体与表结构」后再归档：
  本变更写了 `salaryType` 与「同时保存原始 `salaryDesc`」，对方写了 `FilterHistory`/
  `FilterFavorite` 与更新后的表数；两份都是 `MODIFIED`，后归档方会整块覆盖，需先合出一份
  逐字一致的全文。
  > 2026-11-22 完成：两侧改为同一版（19 张基础表 + 5 个视图、`salaryType`、保留原始
  > `salaryDesc`、筛选历史/收藏与 AI 验证缓存表），md5 一致；归档顺序不再受限。
