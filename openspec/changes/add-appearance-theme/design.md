## Context

PR #129 将 Element Plus 暗色模式引入渲染层，当前 `feature/dark-mode` 分支已包含：`html.dark` 切换、`localStorage` 持久化、`storage` 事件多窗口同步、`OtherSettings` 设置页，以及为了修复浅色配色回归而补充的 `--app-*` 语义 token。相关能力尚未写进主 spec，也没有单测/E2E 锁定。

约束：

- 渲染进程为 Vue 3 + Element Plus + UnoCSS，Electron 多窗口共用默认 session 与同一页面 origin。
- Element Plus 的 `--el-*` token 在浅色下的色值与本项目原设计并不完全一致，不能直接替换原有硬编码色。
- `CLAUDE.md` 要求涉及 UI 交互的改动补齐 E2E，样式改动保留改动前后截图。

## Goals / Non-Goals

**Goals:**

- 固化三种外观模式、默认值、持久化、系统跟随与多窗口同步的行为契约。
- 建立「Element Plus 基础 token + `--app-*` 应用语义 token」两层结构，确保浅色模式与原设计一致。
- 规范设置入口、路由与页面交互。
- 记录既有页面适配范围与新增页面的渐进适配规则。

**Non-Goals:**

- 不把主题写入 daemon 配置、数据库或 `/api/config` 白名单。
- 不在本变更内补齐 PR 合入之后新增页面（如 Oobe、PromptWizardPanel、SkillInstaller 等）的完整暗色走查，只要求其使用 token 并逐步补齐。
- 不改变业务数据、筛选逻辑或自动化流程。
- Electron 原生标题栏/菜单/窗口背景的 `nativeTheme` 同步需要主进程可读的持久化与 IPC，列为后续独立变更。

## Decisions

### D1：状态保存在渲染进程 `localStorage`，不进入配置系统

使用单一 key `geekgeekrun-color-scheme` 保存 `'light' | 'dark' | 'system'`；缺省或非法值解析为 `'system'`。

- 理由：主题纯粹是界面偏好，读取发生在 Vue 挂载之前；`localStorage` 在同 session、同 origin 的多窗口间天然共享，并能用 `storage` 事件无 IPC 完成同步。
- 备选：写入 `~/.geekgeekrun/config/*.json` 或 daemon 配置端点——需要异步读取，无法在首次挂载前同步应用，并会让纯 UI 偏好耦合到配置广播链路。
- 代价：主进程读不到该值，原生标题栏无法在窗口创建前同步；且开发环境 URL 与打包后的 `file://` origin 偏好互不共享。后续做原生同步时再决定是否迁移/镜像到主进程可读存储。

### D2：主题状态用模块级单例 + `ref` 管理

`useColorScheme.ts` 维护 `scheme` 与 `systemDark`，`initColorScheme()` 只初始化一次并在 `main.ts` 挂载前调用；`useColorScheme()` 供设置页消费并提供 `setScheme()`。

- 理由：所有组件与窗口内的调用共享同一份状态，避免多实例不同步；初始化幂等，重复调用安全。
- 备选：Pinia store——同样可行，但该状态需要在 Pinia 实例创建前应用，放到独立 hook 更直接，也避免测试挂载时必须装 Pinia。

### D3：主题应用以 `html.dark` 为唯一开关

引入 `element-plus/theme-chalk/dark/css-vars.css`（在 `element-plus/dist/index.css` 之后），按解析结果切换 `html.dark`，并同步设置根元素内联 `color-scheme` 为 `dark` / `light`。

- 理由：Element Plus 暗色变量本身以 `html.dark` 选择器定义，与其保持一致；`color-scheme` 让原生滚动条/表单控件跟随。
- `matchMedia('(prefers-color-scheme: dark)')` 监听系统变化，仅在 `scheme === 'system'` 时重新应用；其他模式只记录 `systemDark` 备用。
- 多窗口同步监听 `storage` 事件（同 origin 的其他文档才触发），`setScheme()` 在当前窗口直接更新状态并写存储。

### D4：应用级语义 token 分层，浅色保真优先

在 `style/public.scss` 定义 `--app-*`：

- 浅色值取暗色功能引入前的原始设计值（例如 `--app-text-secondary: #666`、`--app-nav-active-shadow-color: rgba(50, 114, 108, 0.187)`、`--app-highlight-warning-bg: #fcd4b7`、`--app-highlight-row-bg: #fffeef`）。
- `html.dark` 下覆盖为 Element Plus 深色 token（如 `var(--el-text-color-regular)`、`var(--el-color-warning-light-8)`）或与暗色语义匹配的显式值。
- 组件只引用 `--app-*` 或语义一致的 `--el-*`，不再直接写死主题相关 hex。

- 理由：直接换 `--el-*` 会改变浅色色值（尤其 `#666 → #909399` 对比度不足、阴影从 0.187 加重到 0.29、高亮变淡），把浅色/暗色差异收敛到 token 层可以既保真又便于后续统一调整。
- 备选：让 Element Plus token 全量接管色板——需要全局覆盖 `--el-*`，会影响组件库自身视觉，范围过大。

### D5：设置入口放在主布局「全局设置」分组

新增 `/main-layout/OtherSettings` 子路由与 `page/OtherSettings/index.vue`，在 `GlabalConfigPart.vue` 的「全局设置」列表追加 `<RouterLink to="./OtherSettings">其他设置</RouterLink>`，页面用 `el-radio-group` + `el-radio-button` 提供三选一。

- 理由：复用主布局现有导航样式与 `router-link-active` 激活态，不新开窗口；设置页只消费 `useColorScheme()`，不持有第二份状态。

### D6：旧页面优先，新页面渐进补齐

PR 以 `ui-v0.17.4` 为基线适配了当时存在的页面；合入 `dev` 时冲突按「保留当前页面实现，只重新套用仍适用的颜色替换」处理，已删除/已重写的页面不强搬旧样式。此后新增页面按 token 规范逐步补暗色走查，不阻塞本次能力落地。

## Risks / Trade-offs

- **[浅色配色再次回归]** → 所有浅色特定值集中在 `--app-*` 的 `:root`，暗色只改 `html.dark`；新增样式禁止直接写死单模式色值；通过截图留档与测试校验。
- **[多窗口不同步]** → 依赖同 session 同 origin；如果未来某窗口改用独立 partition 或不同 origin，`storage` 事件不会跨窗口触发，届时需要改走主进程广播；目前所有窗口加载同一渲染入口，风险可控。
- **[原生标题栏与内容割裂]** → 手动暗色时 Electron 原生标题栏仍为亮色；本变更不解决，记录为后续独立变更（主进程 `nativeTheme.themeSource` + 可读持久化），避免以后误以为已覆盖。
- **[跟随系统与未来 nativeTheme 冲突]** → 若主进程设置 `nativeTheme.themeSource = 'dark'`，渲染层 `prefers-color-scheme` 会跟随应用选择而非真实系统；后续实现原生同步时需由主进程区分系统值与手动值，或调整 `systemDark` 判定来源。
- **[缺少自动化验证]** → 当前仅靠定向单测与人工走查；任务中保留 hook 单测、设置页 E2E 与视觉截图待补项。

## Migration Plan

- 无数据迁移：未保存过主题的用户自动落到 `system`；非法存储值回退 `system`。
- 回滚：移除 `useColorScheme` 初始化与 dark CSS 引入、删除 `OtherSettings` 路由/入口与 `--app-*` token 即可恢复到纯浅色界面；不涉及持久化 schema 或 daemon。
- 本变更的代码主体已在当前分支合入；任务清单用勾选项记录已完成项与待补验证/后续适配项。

## Open Questions

（无）
