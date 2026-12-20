## Context

渲染进程的模态框来自三类入口：模板里的 `<el-dialog>`、`<el-drawer>`，以及命令式的
`ElMessageBox.confirm`。Element Plus 对这三类都默认允许「点击遮罩关闭」与「按 Esc 关闭」：

- `dialogProps`：`closeOnClickModal: true`、`closeOnPressEscape: true`；
- `drawerProps` 继承 `dialogProps`，行为相同；
- MessageBox 的同名选项默认同为 true。

当前项目共有 14 个 dialog/drawer 与 7 处 MessageBox（Prompt 生成向导已改为独立 Electron
窗口，不再计入）。它们承载 Prompt 预览、正则生成、城市选择、简历/提示词提醒等有状态内容；
任何隐式关闭都会让用户以为保存成功或丢失已填数据，而界面没有恢复入口。

约束：Element Plus 的 `ElConfigProvider` 不支持 dialog/drawer 的默认属性配置，无法在应用根部
一次性改掉；只能在每个实例上显式声明，或用测试守住。

不变量本身已由 `2026-11-22-add-modal-close-guard` 归档进 `desktop-app`，本变更只做收尾：
补上「静态扫描必须失败」的约束，并补回被删掉的 E2E。

## Goals / Non-Goals

**Goals:**

- 全项目模态框在用户未点击明确关闭控件时保持打开，包括遮罩点击与 Esc。
- 新增模态框时，漏写属性会在单测阶段失败，而不是靠 code review 发现。
- 配置页文案与实现一致。

**Non-Goals:**

- 不修改 Element Plus 内部默认值，不 monkey-patch 组件 props。
- 不统一各对话框的打开/关闭动画、尺寸或遮罩颜色。
- 不禁止标题栏关闭按钮、`v-model` 驱动的程序化关闭，或明确声明需要快捷关闭的例外场景。

## Decisions

### D1：逐实例显式声明，而非改全局默认

`ElConfigProvider` 没有 dialog/drawer 配置项；直接修改 `ElDialog.props.closeOnClickModal.default`
会影响所有依赖默认值的代码，升级 Element Plus 时还可能失效。选择在每个实例上写
`:close-on-click-modal="false"` 与 `:close-on-press-escape="false"`，优点是可 grep、可审查、
作用域明确；代价是新增模态框必须记得写，由静态扫描兜底。

### D2：静态扫描同时覆盖模板与 MessageBox

Vue 模板用 `@vue/compiler-sfc` + `@vue/compiler-dom` 解析，检查 `el-dialog` / `ElDialog` /
`el-drawer` / `ElDrawer` 节点是否同时绑定了两个属性为 `false`。MessageBox 是命令式调用，
逐个解析调用参数成本高：按文件统计 `ElMessageBox.confirm(` 的调用数与
`closeOnClickModal: false` / `closeOnPressEscape: false` 的出现数，二者不少于调用数即通过。
这是启发式（选项对象抽成变量时可能误报），但现有调用都是内联字面量，且失败信息足够定位；
将来若引入变量选项，可把扫描升级为 AST 分析。

### D3：Esc 与遮罩一并禁止

只禁遮罩仍会留下「顺手按 Esc」丢数据的路径；两类隐式关闭对用户的后果相同。因此 Esc 默认也
关闭。若将来某个只读提示框明确希望 Esc 可关，允许在对应实例上打开，但 MUST 在该变更的
spec/design 里写明理由，并同步调整静态扫描的例外清单。

### D4：E2E 只验证一条代表链路，且必须落在仍是 `el-dialog` 的界面上

逐个模态框都写 E2E 成本过高，且行为由同一组 props 决定。选一个仍以 `el-dialog` 呈现的真实
对话框作为代表：打开后点击遮罩、按 Esc 断言它仍在，点「取消」断言正常关闭。其余实例由静态
扫描覆盖。

原先选的是 Prompt 生成向导，但向导在 `d15b2cc5` 改成独立窗口后，`el-dialog` 那条用例被删，
替代用例没补——规范里「E2E 至少覆盖一个对话框」于是落空。本变更把代表用例移到职位类型选择
对话框上（它仍是 `el-dialog`，且不依赖 LLM/网络）。

### D5：在原 requirement 上 MODIFIED，不新增同义 requirement

同一不变量已由 `2026-11-22-add-modal-close-guard` 归档。并发会话另起名「渲染进程模态框的
关闭方式」再 ADDED 一条，会让主 spec 出现两条同义要求——`validate --strict` 只查结构，查不出
语义重复。因此本变更把 delta 写成 MODIFIED：整块重写既有 requirement，只增量补上静态扫描的
失败语义与一条 scenario；与已归档内容的差异因此一眼可见。

## Risks

- **嵌套模态框**：在一个 dialog 内再打开 dialog 时，Esc 由最上层处理；两个都关闭 Esc 后，
  关闭只能走各自按钮。现有实现没有依赖 Esc 逐层退出的交互。
- **Element Plus 升级**：属性名若变化，编译/静态扫描会暴露；E2E 覆盖代表链路。
- **MessageBox 统计误报**：选项对象被抽成变量时计数会偏低；现有调用全为内联，暂不处理，
  发现误报时升级为 AST 扫描。

## Migration Plan

纯 UI 行为收紧，无数据迁移。已有对话框无需迁移；新增对话时按 `CLAUDE.md` 的硬规则声明两项属性。
若某处确实需要 Esc 关闭，按 D3 在对应变更中显式放开并记录理由。
