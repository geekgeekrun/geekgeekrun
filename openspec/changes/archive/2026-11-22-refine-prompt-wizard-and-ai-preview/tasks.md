## 0. 归档前置（跨变更协调）

- [x] 0.1 归档前改正旧 delta：`add-prompt-and-filter-tooling` 的「Prompt 生成向导」改步骤顺序（工作经验先于薪资）、工作经验多选、实习联动与活跃度初值；`add-ai-filter-verification` 的入口位置由「列表上方」改为左下角浮窗，并补卡片/详情标签结构。验证：`openspec validate --changes --strict` 通过且两份 delta 与本文不冲突。
  > 2026-11-22 完成：两份 delta 的步骤顺序、工作经验多选与浮窗入口已改。活跃度初值旧 delta
  > 未描述（不冲突）；卡片/详情标签旧 delta 只保留状态集合这一粗粒度约定，细化形态只写在
  > 本变更里，避免同一行为写两遍。

## 1. Prompt 生成向导改为模态独立窗口

- [x] 1.1 主进程新增 `prompt-wizard-window.ts`：内容区 1000×640、`resizable:false`、`modal:true`、以调用方为 parent；完成/取消/关窗分别 resolve 条件或 `null`，重复打开复用同一 Promise。验证：E2E 断言 `innerHeight≈640`、`isModal()===true`、`isResizable()===false`，取消后窗口关闭且不生成 Prompt
- [x] 1.2 新增 `#/promptWizard` 页面与 `prompt-wizard:get-params / finish / cancel` IPC；`PromptAuthoringPanel` 改为 `openWizard()` 返回 Promise，旧的页面内 `PromptWizardDialog` 删除。验证：`PromptAuthoringPanel.test.ts` 覆盖打开参数、完成回填、取消不生成

## 2. 向导步骤与工作经验

- [x] 2.1 步骤顺序改为 工作地 → 工作经验 → 薪资 → 公司与关键词 → 活跃度 → 不合适处理 → 查看生成结果；校验步骤索引随之调整。验证：`PromptWizardPanel.test.ts` 七步用例与 E2E 逐步断言
- [x] 2.2 工作经验改为复选框多选（`expKinds`）；「不筛选」为默认不勾选的独立复选框（`expNoFilter`），勾选后隐藏选项、快速填入、分割线与「将描述为」，不产生经验条件。验证：单测「勾选不筛选后隐藏」与 E2E 分割线计数断言
- [x] 2.3 快速填入移到输入框下方；点击后自动勾选「输入年限」并填年数；「输入年限」0-0 视为无效值，不进入描述与经验条件。验证：单测 0-0 过滤与多选拼接用例
- [x] 2.4 勾选实习时，薪资的「实习 / 兼职 - 按日计薪（元/天）」自动勾选并禁用，取消实习后解除；`filter-prompt-builder.mjs` 支持 `workExpKinds` 数组。验证：单测与 E2E「勾选实习后按日计薪强制勾选和禁用」
- [x] 2.5 活跃度初值沿用配置页当前 `markAsNotActiveSelectedTimeRange`（默认 7），经 `openWizard` 参数传入窗口。验证：单测初值用例；E2E 进入活跃度即显示「本月活跃」，拖到最左为「不筛选」

## 3. 生成规则预览表

- [x] 3.1 薪资字段名加工作类型前缀（全职工作 / 兼职工作 / 兼职/实习工作）。验证：`filter-rule-preview.test.ts` 标签用例
- [x] 3.2 只展示已勾选计薪方式对应的薪资行；未提供计薪方式时按全职月薪处理。验证：单测过滤用例；E2E「只展示已勾选计薪方式对应的薪资行」
- [x] 3.3 「字段」列加宽到 210px，长标签不换行。验证：预览弹窗截图走查

## 4. AI 评估的入口与展示

- [x] 4.1 AI 评估入口改为左下角固定浮窗，可折叠为一行标题；包含已选数量、全选/清空、评估按钮、进度与「使用缓存结果」开关。验证：预览 E2E 的浮窗位置/折叠用例
- [x] 4.2 卡片先展示「AI匹配度：N%」（绿/红/灰），再复用正则模式的处置标签；见解/原因/思考只在详情展示。验证：本地模型桩截图走查 + `verify:ai-verification-ui`
- [x] 4.3 详情通过时只显示「AI 通过」；不通过拆成「AI 不通过」+ 原因标签（经验/薪资/学历/工作地/公司/职位详情/活跃度）；缓存标签统一为「AI评估结果来自缓存」。验证：本地模型桩截图与 DOM 文本断言
- [x] 4.4 非 AI 筛选模式下详情不传入 AI 状态，AI 区块不渲染。验证：`PageJobsMain` 传参与走查
- [x] 4.5 未勾选「使用缓存结果」时，待判定职位即使已有缓存结果也显示「AI正在评估」；勾选缓存且已有缓存结果的职位不显示该标签。验证：`ai-filter-verification.test.mjs` 的 `pendingJobIds` / `useCache` 用例 + 模型桩延迟走查

## 5. 缺陷与文案

- [x] 5.1 弹窗移出详情滚动容器，遮罩与毛玻璃覆盖吸顶搜索条（KI-36）。验证：`elementFromPoint` 命中弹窗 + 截图
- [x] 5.2 两态统一从守护进程取职位库快照并等待就绪，不再依赖 sqlite3 CLI（KI-37）。验证：假 daemon 实测开发态与正式服务均为 `source=daemon`
- [x] 5.3 活跃度初值、非 AI 模式 AI 区块、不合适原因职位类型、首屏 `previewFor(null)` 渲染报错（KI-38 ~ KI-41）。验证：对应单测 / 走查
- [x] 5.4 预览页面向用户的「验证」统一为「评估」（待AI评估、AI正在评估、AI评估结果来自缓存、AI 评估所选、开始评估等），类名/接口/表名不变。验证：E2E 按钮名与 `verify:ai-verification-ui` 通过

## 6. 验证门槛

- [x] 6.1 `pnpm --filter geekgeekrun-ui typecheck` 不新增错误（棘轮仍在 114）
- [x] 6.2 相关单测：`PromptWizardPanel.test.ts`、`PromptAuthoringPanel.test.ts`、`filter-rule-preview.test.ts`、`llm-job-filter-cache.test.mjs`、`ai-filter-verification.test.mjs`、`mock-api-plugin.test.mjs` 全部通过
- [x] 6.3 目标 E2E：向导 7 条、预览窗口 1 条、mock 自动开聊 1 条通过；`pnpm --filter mock-boss-site verify:ai-verification-ui` 与 `smoke` 通过
- [x] 6.4 `pnpm verify`（模块解析 + worker 干净）通过
- [x] 6.5 全量 `pnpm test:unit`：当前环境 better-sqlite3 被 Electron ABI 占用，未能执行；需退出 Electron/mock dev server 后补跑。
  > 2026-11-22 完成：196 个测试文件、2157 passed / 11 skipped；`pnpm test:coverage`
  > 行覆盖率 85.32%（门槛 80%）。
