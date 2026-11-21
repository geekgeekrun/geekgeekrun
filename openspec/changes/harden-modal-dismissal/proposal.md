## Why

Element Plus 的 `el-dialog` / `el-drawer` 默认允许点击遮罩与按 Esc 关闭，`ElMessageBox`
的 `closeOnClickModal` / `closeOnPressEscape` 同样默认为 true。用户常在向导、Prompt 预览、
城市选择、简历提醒等框内填写或确认内容，误点遮罩或顺手按 Esc 会静默关闭并丢掉已填数据。

实现已随 `106e7cad`（遮罩）与 `35f54d7f`（Esc）落地，规范已随
`2026-11-22-add-modal-close-guard` 归档进 `desktop-app` 的「渲染层模态框的关闭守卫」。
本变更不再新增同义 requirement，只做两件收尾：

1. 在原 requirement 上补「新增模态框被静态扫描拦住」这条约束（原 requirement 只说要静态扫描，
   没写漏写属性时测试必须失败）；
2. 补回 E2E 回归。原来的遮罩/Esc 用例开在 Prompt 向导的 `el-dialog` 上，向导改成独立
   Electron 窗口后该用例随 `6274986c` 删除，替代用例一直没补，目前只剩静态扫描在守。

另外把配置页「期望职位信息」的文案差异（主 spec 与代码不一致）收敛掉。

## What Changes

### 1. 收紧既有 requirement（MODIFIED）

- 不新增 requirement。把 `desktop-app` 的「渲染层模态框的关闭守卫」整体重写一遍（MODIFIED
  的语义就是整块替换），在回归一段里点名静态扫描文件，并新增 scenario
  「新增模态框被静态扫描拦住」。

### 2. 补回 E2E 回归

- `auto-chat-config.spec.ts` 在一个**仍以 `el-dialog` 呈现**的真实对话框上覆盖：打开后点击
  遮罩、按 Esc，断言对话框仍在；点「取消」后正常关闭。
- 同时修正依赖「按 Esc 关闭抽屉」的既有 E2E helper（`closeAssetDrawer`）：抽屉已禁止 Esc
  关闭，helper 改为点击标题栏关闭按钮。

### 3. 配置页文案对齐

- 配置页筛选项「期望职位信息」改为「期望职位」，与代码和现有交互一致。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `desktop-app`: 「渲染层模态框的关闭守卫」补充静态扫描的失败要求与对应 scenario；不新增
  requirement，避免与 `2026-11-22-add-modal-close-guard` 归档的内容重复。
- `filter-authoring`: 「配置页筛选条件的状态指示与单条恢复」的筛选项清单文案由
  「期望职位信息」改为「期望职位」。

## Impact

- **ui（renderer）**：`PromptAuthoringPanel`、`FilterExplanationDialog`、`JobTypePickerDialog`、
  `FilterAssetDrawer`、`CityChooser`、`JobLibrary`、`MarkAsNotSuitRecord`、`StartChatRecord`、
  `ResumeEditor`、`ReadNoReplyReminder`、`FilterAssetList`、`BrowserDownloadProgress` 与主配置页。
  当前 14 个 dialog/drawer 与 7 处 MessageBox 已全部显式关闭两项。
- **测试**：`modal-overlay-close.test.ts`（静态扫描，已存在）；`auto-chat-config.spec.ts`
  恢复遮罩/Esc 用例并修正抽屉关闭 helper。
- **兼容性**：纯 UI 行为收紧，不涉及配置、数据库、协议或运行时数据。
