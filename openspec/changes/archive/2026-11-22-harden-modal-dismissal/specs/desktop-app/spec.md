## MODIFIED Requirements

### Requirement: 渲染层模态框的关闭守卫

渲染进程里的模态框 SHALL 只经用户显式操作关闭：点击遮罩与按 Esc MUST NOT 关闭对话框，
关闭入口只有明确的「取消 / 关闭」按钮或代码里的 `v-model`。用户在框内填写或确认内容时，
误点遮罩或顺手按 Esc 会静默关闭并丢掉已填数据，事后无法恢复。

- 每个 `<el-dialog>` / `<el-drawer>` MUST 显式写 `:close-on-click-modal="false"` 与
  `:close-on-press-escape="false"`；
- 每次 `ElMessageBox.confirm` 等调用 MUST 在选项里写 `closeOnClickModal: false` 与
  `closeOnPressEscape: false`；
- 该约束对新增模态框默认生效；确有产品需求要放开时，MUST 走规范变更记录，不得只在代码里去掉属性。

回归 MUST 由两层守住：静态扫描 `packages/ui/src/main/utils/modal-overlay-close.test.ts` 覆盖
全部对话框模板与 `ElMessageBox` 调用；E2E 至少覆盖一个真实对话框的遮罩点击与按 Esc 不关闭。

#### Scenario: 点击遮罩不关闭对话框

- **WHEN** 用户打开对话框并在其中填写了内容，然后点击对话框外的遮罩
- **THEN** 对话框 SHALL 保持打开
- **AND** 已填写的内容 MUST NOT 被清空或丢弃

#### Scenario: 按 Esc 不关闭对话框

- **WHEN** 对话框打开且用户按下 Esc
- **THEN** 对话框 SHALL 保持打开
- **AND** 已填写的内容 MUST NOT 被清空或丢弃

#### Scenario: 显式按钮正常关闭

- **WHEN** 用户点击对话框的「取消」或「关闭」按钮
- **THEN** 对话框 SHALL 关闭
- **AND** 关闭行为 MUST 只由该显式操作触发

#### Scenario: 新增模态框被静态扫描拦住

- **WHEN** 新增的 dialog / drawer 缺少任一关闭属性，或新增的 MessageBox 调用缺少任一选项
- **THEN** `modal-overlay-close.test.ts` MUST 失败并指出文件与缺失项
- **AND** 不得只靠 code review 发现
