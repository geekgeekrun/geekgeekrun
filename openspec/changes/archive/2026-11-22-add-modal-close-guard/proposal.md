## Why

> **回溯立项**：实现已先行落地（`106e7cad` 关闭遮罩点击、`35f54d7f` 关闭 Esc），此处补齐规范工件。

Element Plus 的对话框默认「点击遮罩关闭」「按 Esc 关闭」。用户在对话框里填写或确认内容时，
误点遮罩或顺手按 Esc 会静默关闭并丢掉已填数据，事后无法恢复。项目已在全部
`<el-dialog>` / `<el-drawer>` / `ElMessageBox` 上禁用这两项行为，并加了静态扫描回归，
但 `desktop-app` 主 spec 里的「模态窗口惯用法」只描述 BrowserWindow 的 IPC Promise 收尾，
没有覆盖渲染层对话框的关闭入口——这条约束目前只存在于 CLAUDE.md 与测试代码里，缺少规范依据，
后续新增对话框时也没有可校验的条文。

## What Changes

- 在 `desktop-app` 能力新增要求「渲染层模态框只经显式操作关闭」：
  - 每个 `<el-dialog>` / `<el-drawer>` MUST 显式写 `:close-on-click-modal="false"` 与
    `:close-on-press-escape="false"`；
  - 每个 `ElMessageBox.confirm` 等调用 MUST 在选项里写 `closeOnClickModal: false` 与
    `closeOnPressEscape: false`；
  - 关闭只走明确的「取消 / 关闭」按钮或代码里的 `v-model`；
  - 除非有明确产品需求（走规范变更记录），不得放开这两项。
- 回归手段写进要求：静态扫描覆盖全部对话框模板，E2E 至少覆盖一个对话框的遮罩点击不关闭。
- 不改变任何现有业务流程；本条约束对新增对话框默认生效。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `desktop-app`: 新增「渲染层模态框的关闭守卫」要求——所有渲染层模态框 MUST 禁用遮罩点击与
  Esc 关闭，只经显式按钮或 `v-model` 关闭；静态扫描与 E2E 分别守住模板与运行时行为。

## Impact

- `packages/ui/src/renderer/src/**/*.vue`（全部对话框与抽屉的关闭属性）
- `packages/ui/src/main/utils/modal-overlay-close.test.ts`（静态扫描）
- `e2e/auto-chat-config.spec.ts`（遮罩点击不关闭的 E2E）
- `CLAUDE.md`（前端模板与 E2E 硬规则）
- 不影响主进程窗口惯用法、不影响数据流与配置落盘。
