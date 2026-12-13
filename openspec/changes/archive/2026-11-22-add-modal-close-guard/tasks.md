# Tasks

> 实现已先行落地（`b5fe151b`、`3d57cec2`），本清单按回溯立项补齐并逐条核对。

## 1. 模态框关闭属性

- [x] 1.1 全部 `<el-dialog>` / `<el-drawer>` 显式写 `:close-on-click-modal="false"`，`modal-overlay-close.test.ts` 静态扫描通过
- [x] 1.2 全部 `<el-dialog>` / `<el-drawer>` 显式写 `:close-on-press-escape="false"`，静态扫描通过
- [x] 1.3 全部 `ElMessageBox.confirm` 等调用在选项里写 `closeOnClickModal: false` 与 `closeOnPressEscape: false`，静态扫描通过

## 2. 回归防护

- [x] 2.1 静态扫描 `packages/ui/src/main/utils/modal-overlay-close.test.ts` 覆盖模板与 `ElMessageBox` 调用，`pnpm test:unit` 通过
- [x] 2.2 E2E「Prompt 生成向导：点击遮罩不会关闭对话框」验证运行时行为，目标用例通过
- [x] 2.3 `CLAUDE.md` 的前端硬规则同步记录遮罩与 Esc 两项约束

## 3. 规范落地

- [x] 3.1 `openspec validate add-modal-close-guard --strict` 通过
- [x] 3.2 本补记变更归档，delta 并入 `openspec/specs/desktop-app/spec.md`
