## Context

`packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue` 是自动开聊配置页。模板在同一个 `<el-form>` 内按顺序渲染三张 `el-card.config-section`：

1. 摸鱼模式（`isSageTimeEnabled` / `sageTimeOpTimes` / `sageTimePauseMinute`）
2. 搜索条件（职位来源列表 `JobSourceDragOrderer` + BOSS 推荐筛选遍历方式）
3. 筛选条件（「职位列表筛选条件 / 职位详情筛选条件」Card，含字符串/正则与 AI 两个选项卡）

卡片之间仅由 `.config-section + .config-section { margin-top: 10px }` 拉开间距，没有依赖 DOM 顺序的脚本逻辑；`scrollIntoViewIfNeeded` 引用的 `jobSourceFormItemSectionEl`、`salarySectionEl` 都是模板 ref，不依赖顺序。

## Goals / Non-Goals

**Goals:**

- 让自动开聊配置页三张卡片按「筛选条件 → 搜索条件 → 摸鱼模式」自上而下展示。
- 修正因位置变化而指向错误方向的提示文案。
- 同步 spec 与 E2E 断言。

**Non-Goals:**

- 不改任何配置字段、校验规则、保存逻辑或运行时行为。
- 不改卡片内部结构（筛选条件 Card 内的选项卡、工具按钮、策略区块行顺序保持原样）。
- 不改 OOBE 配置向导里的步骤顺序。

## Decisions

### D1 直接调整模板中三张 `el-card` 的先后顺序

只移动模板节点，不改样式、不改卡片内部结构。用 CSS `order` 或 flex 反转会留下模板顺序与视觉顺序不一致的隐患（键盘 Tab 顺序、表单校验顺序、测试的 DOM 顺序都会与视觉不符）。直接移动 DOM 节点后，Tab 顺序、校验顺序、外观顺序三者一致。

### D2 同步修改搜索条件卡片的方向性提示文案

搜索条件 Card 中的 tooltip 原文为「……会在BOSS直聘页面上自动组合下方设置的筛选条件」，原指下方第三张卡片；重排后该卡片在上方，改为「上方设置的筛选条件」。同一 Card 内「下方展示的各条目」指的是职位来源条目本身仍在按钮下方，保持不变。

### D3 E2E 断言卡片顺序并补齐摸鱼模式位置

`e2e/auto-chat-config.spec.ts` 的「页面布局」用例原先断言 `filterIndex > sourceIndex`。改为断言筛选条件 Card 在最前、搜索条件卡片居中、摸鱼模式卡片在最后，并保留该用例对选项卡、工具按钮、标题与字段相对位置的断言。

## Risks / Trade-offs

- [表单校验失败时的滚动位置可能随字段顺序变化] → Element Plus 按 DOM 顺序定位第一个出错的 `el-form-item`，重排后先是筛选字段，符合新的视觉顺序，无误导。
- [用户对新位置需要重新适应] → 属于本次需求的预期变化，卡片间距和样式不变，内容可识别性不受影响。

## Migration Plan

无数据迁移；纯界面重排。回滚即把三张 `el-card` 还原回原顺序并恢复文案与断言。
