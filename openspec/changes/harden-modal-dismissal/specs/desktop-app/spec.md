## ADDED Requirements

### Requirement: 渲染进程模态框的关闭方式

渲染进程的所有模态框——`el-dialog`、`el-drawer` 与 `ElMessageBox` 系列——MUST NOT 因点击
遮罩（overlay）或按 Esc 而关闭。用户常在框内填写或确认内容，这两种隐式关闭会静默丢弃已填
数据，且界面没有恢复入口。

关闭 MUST 只来自以下明确动作：

- 标题栏关闭按钮或「取消 / 关闭」按钮；
- 代码里把 `v-model` / Promise 结果显式置为关闭；
- 在 spec/design 中写明理由并同步调整静态扫描例外清单的「需要快捷关闭」场景（当前没有）。

实现上，每个 `<el-dialog>` / `<el-drawer>` MUST 显式声明
`:close-on-click-modal="false"` 与 `:close-on-press-escape="false"`；每个
`ElMessageBox.confirm` 等调用 MUST 在选项里声明 `closeOnClickModal: false` 与
`closeOnPressEscape: false`。静态扫描测试
`packages/ui/src/main/utils/modal-overlay-close.test.ts` MUST 覆盖 Vue 模板与 MessageBox
调用，缺失任一项即失败。

#### Scenario: 点击遮罩不关闭

- **WHEN** 用户打开任一 dialog / drawer / MessageBox 后点击对话框外的遮罩
- **THEN** 对话框 SHALL 保持打开，已填内容与当前步骤不变

#### Scenario: 按 Esc 不关闭

- **WHEN** 用户打开任一 dialog / drawer / MessageBox 后按 Esc
- **THEN** 对话框 SHALL 保持打开
- **AND** MUST NOT 触发取消、关闭或丢弃未确认内容

#### Scenario: 显式关闭仍然有效

- **WHEN** 用户点击标题栏关闭按钮或页面提供的「取消 / 关闭」按钮
- **THEN** 对话框 SHALL 正常关闭
- **AND** 取消语义（如未保存不写配置）SHALL 保持不变

#### Scenario: 新增模态框被静态扫描拦住

- **WHEN** 新增的 dialog / drawer 缺少任一关闭属性，或新增的 MessageBox 调用缺少任一选项
- **THEN** `modal-overlay-close.test.ts` MUST 失败并指出文件与缺失项
- **AND** 不得只靠 code review 发现
