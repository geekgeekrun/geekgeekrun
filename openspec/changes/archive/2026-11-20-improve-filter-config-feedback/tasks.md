> **回溯立项**：以下任务在 `ccbde3e1`、`320848e3`、`eb1a548d`、`dbaf3af3` 中已实现并验证，
> 此处按实际做法回填。

## 1. 校验随筛选方式收敛（D1）

- [x] 1.1 把四条正则校验抽成 `regexTabFormRules`，`formRules` 改为 `computed`，仅在
      `jobFilterMatchType === 'regex'` 时并入
- [x] 1.2 `el-form` 增加 `:validate-on-rule-change="false"`，避免切 tab 触发全表单校验
- [x] 1.3 确认 `expectSalaryTypeList` 仍无条件校验（两种模式下都是运行时不变量）
- [x] 1.4 E2E：AI 模式下非法正则不拦保存且已写盘；切回正则 tab 后同一份正则照旧拦下

## 2. 策略行的前提说明（D2）

- [x] 2.1 `NotSuitStrategyCard` 每行新增 `disabledReason`，条件未设置时作为 placeholder
- [x] 2.2 范围列在"只跳过、不标记"策略下另给 `选择会"标记不合适"的策略后可设置`
- [x] 2.3 组件单测断言六个条目各自的 placeholder 文案
- [x] 2.4 E2E 在既有「未设置条件时策略行仍展示」用例中补 placeholder 断言

## 3. 筛选项状态圆点（D3 / D4）

- [x] 3.1 新增 `FilterStatusDot`（三态、tooltip、双击/回车恢复）与 `FilterStatusRow`
      （标题 + 缩进 1.25em 的内容区）
- [x] 3.2 七个筛选项接入状态计算：空=灰、有效=绿、正则非法或未勾选计薪方式=红
- [x] 3.3 输入型条目（期望投递公司、屏蔽公司、三条职位正则）聚焦期间显示灰色，失焦后重算
- [x] 3.4 配置加载完成后抓取快照；双击按条目字段清单回填并 `clearValidate`
- [x] 3.5 圆点改为标题文本的首个内联子元素（`padding-left: 1.25em` + `margin-left: -1.25em`），
      并上移 `0.1em` 补正中文字形视觉中心
- [x] 3.6 薪资的说明文字移入内容区，避免与缩进后的复选框组错开
- [x] 3.7 组件单测（状态类名、tooltip、双击触发、testId）与 E2E（三态、聚焦灰、双击恢复）

## 4. 验收

- [x] 4.1 `pnpm test:unit` 2046 passed / 11 skipped
- [x] 4.2 `playwright auto-chat-config.spec.ts` 40 passed
- [x] 4.3 `verify:typecheck-ratchet` 114 = 基线；`pnpm verify` 通过
- [x] 4.4 `build:unpack` + 全量 E2E 105 passed
- [x] 4.5 实测七个圆点的垂直中心偏差 ≤0.1px、圆点与文字间距恒为 7px（0.5em @14px）
