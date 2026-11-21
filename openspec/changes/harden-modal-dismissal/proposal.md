## Why

Element Plus 的 `el-dialog` / `el-drawer` 默认允许点击遮罩与按 Esc 关闭，`ElMessageBox`
的 `closeOnClickModal` / `closeOnPressEscape` 同样默认为 true。用户常在向导、Prompt 预览、
城市选择、简历提醒等框内填写或确认内容，误点遮罩或顺手按 Esc 会静默关闭并丢掉已填数据。
项目里现有 15 个 dialog/drawer 与 7 处 MessageBox，行为各自为政，也没有约束防止新增实例
重新带回默认行为。

实现已随 `106e7cad`（遮罩）与 `35f54d7f`（Esc）落地；本变更把这条跨页面不变量补成规范，
并记录防回退方式，避免规范与代码继续脱节。

## What Changes

### 1. 统一模态框关闭方式

- 所有 `<el-dialog>` / `<el-drawer>` 显式声明 `:close-on-click-modal="false"` 与
  `:close-on-press-escape="false"`。
- 所有 `ElMessageBox.confirm` 等调用在选项里声明 `closeOnClickModal: false` 与
  `closeOnPressEscape: false`。
- 关闭只来自明确的「取消 / 关闭」按钮、标题栏关闭按钮，或代码里对 `v-model` / Promise
  结果的显式处理。当前没有任何需要放开这两项的例外。

### 2. 防回退

- 静态扫描测试 `packages/ui/src/main/utils/modal-overlay-close.test.ts` 同时检查 Vue 模板
  与 MessageBox 调用；缺失任一项即失败。
- E2E「点击遮罩或按 Esc 都不会关闭对话框」真实操作遮罩与 Esc 后断言对话框仍在。
- 规则写入 `CLAUDE.md` 的前端模板与 E2E 硬规则。

### 3. 配置页文案对齐

- 配置页筛选项「期望职位信息」改为「期望职位」，与代码和现有交互一致。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `desktop-app`: 新增「渲染进程模态框的关闭方式」requirement——dialog / drawer / MessageBox
  不得因遮罩点击或 Esc 关闭，并要求静态扫描覆盖。
- `filter-authoring`: 「配置页筛选条件的状态指示与单条恢复」的筛选项清单文案由
  「期望职位信息」改为「期望职位」。

## Impact

- **ui（renderer）**：`PromptWizardDialog`、`PromptAuthoringPanel`、`FilterExplanationDialog`、
  `JobTypePickerDialog`、`FilterAssetDrawer`、`CityChooser`、`JobLibrary`、
  `MarkAsNotSuitRecord`、`StartChatRecord`、`ResumeEditor`、`ReadNoReplyReminder`、
  `FilterAssetList`、`BrowserDownloadProgress` 与主配置页。
- **测试**：新增 `modal-overlay-close.test.ts`；`auto-chat-config.spec.ts` 增加遮罩/Esc 用例。
- **文档**：`CLAUDE.md` 增加硬规则。
- **兼容性**：纯 UI 行为收紧，不涉及配置、数据库、协议或运行时数据。
