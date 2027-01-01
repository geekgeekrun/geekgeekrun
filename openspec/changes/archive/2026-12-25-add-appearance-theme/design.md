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
- 不在本变更内处理暗色走查中发现的文字对比度问题（如 `color-orange`、滑块刻度 `#1989FA`），另批处理。
- 不改变业务数据、筛选逻辑或自动化流程。
- 不改变窗口的自定义无边框/标题栏结构，仅通过 Electron `nativeTheme` 同步原生标题栏、菜单与系统配色。

## Decisions

### D1：状态保存在渲染进程 `localStorage`，不进入配置系统

使用单一 key `geekgeekrun-color-scheme` 保存 `'light' | 'dark' | 'system'`；缺省或非法值解析为 `'system'`。

- 理由：主题纯粹是界面偏好，读取发生在 Vue 挂载之前；`localStorage` 在同 session、同 origin 的多窗口间天然共享，并能用 `storage` 事件无 IPC 完成同步。
- 备选：写入 `~/.geekgeekrun/config/*.json` 或 daemon 配置端点——需要异步读取，无法在首次挂载前同步应用，并会让纯 UI 偏好耦合到配置广播链路。
- 代价：原生标题栏无法跟随；且开发环境 URL 与打包后的 `file://` origin 偏好互不共享。
- 主进程镜像：渲染层在初始化/切换时经 `appearance-theme:set` IPC 把模式写入 `userData/appearance-theme.json`，用于创建窗口时的 `backgroundColor` 与 `nativeTheme.themeSource`；`localStorage` 仍是渲染层的事实来源。镜像文件缺失/损坏时回退 `system`。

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

PR 以 `ui-v0.17.4` 为基线适配了当时存在的页面；合入 `dev` 时冲突按「保留当前页面实现，只重新套用仍适用的颜色替换」处理，已删除/已重写的页面不强搬旧样式。暗色走查发现的新页面/弹窗（Oobe、PromptWizard、MessageBox、SkillInstaller）与既有页面残留（ResumeEditor、协议 iframe 等）在 2026-12-25 同一轮修复。

### D7：首帧前主题初始化与主进程窗口背景

- `packages/ui/src/renderer/public/theme-init.js` 作为 `<head>` 中的阻塞式经典脚本（满足 CSP `script-src 'self'`），在模块脚本/CSS 应用前同步读取 `localStorage` 与 `matchMedia` 并设置 `html.dark` / `color-scheme`，消除暗色启动白闪。
- 主进程通过 `utils/appearance-theme.ts` 读取 `userData/appearance-theme.json` 镜像；所有 `BrowserWindow` 工厂传入 `backgroundColor: getWindowBackgroundColor()`，IPC 收到切换后同步更新现存窗口背景色。
- 主进程在 `app.whenReady()` 后按镜像设置 `nativeTheme.themeSource`（早于首个窗口创建）；切换时 `appearance-theme:set` 作为 `invoke` 处理器同步设置 `themeSource` 并返回应用后的 `isDark`。渲染层 `setScheme('system')` 等待该结果更新 `systemDark`，避免手动暗色把 `themeSource` 设为 `dark` 后残留错误的系统判定。
- 协议页 iframe 通过 `?theme=dark` 传初始主题并监听 `geekgeekrun:theme` postMessage；landing-page 只用 class 选择器做暗色覆盖（不破坏 IE11 安装器兼容）。

## Risks / Trade-offs

- **[浅色配色再次回归]** → 所有浅色特定值集中在 `--app-*` 的 `:root`，暗色只改 `html.dark`；新增样式禁止直接写死单模式色值；通过截图留档与测试校验。
- **[多窗口不同步]** → 依赖同 session 同 origin；如果未来某窗口改用独立 partition 或不同 origin，`storage` 事件不会跨窗口触发，届时需要改走主进程广播；目前所有窗口加载同一渲染入口，风险可控。
- **[原生标题栏与内容割裂]** → 已通过 `nativeTheme.themeSource` 在启动（按镜像）与切换时同步原生标题栏/菜单；仅在标题栏使用 Electron 默认原生外观，不涉及平台自定义标题栏。
- **[nativeTheme 影响跟随系统判定]** → 手动模式把 `themeSource` 设为 `dark`/`light` 后，渲染层 `prefers-color-scheme` 会跟随应用选择；切回 `system` 时由主进程切回 `themeSource='system'` 并返回真实系统解析结果，渲染层以该结果更新 `systemDark`。
- **[镜像与 localStorage 双写漂移]** → 渲染层以 localStorage 为准，镜像只用于窗口背景；每次初始化/切换都覆盖写入镜像，镜像读取失败退回 `system`，不会影响渲染层主题。
- **[IE11 安装器兼容]** → landing-page 暗色样式只用 `html.dark` class 选择器，不使用 CSS 自定义属性/Grid/gap；安装器不传 `?theme=dark`，保持原有浅色外观。

## Migration Plan

- 无数据迁移：未保存过主题的用户自动落到 `system`；非法存储值回退 `system`。
- 旧版本升级后首次启动若只有 `localStorage` 没有 `appearance-theme.json`，主进程按 `system` 设窗口背景，渲染层初始化后会立即补写镜像，后续窗口/下次启动即生效。
- 回滚：移除 `useColorScheme` 初始化与 dark CSS 引入、删除 `OtherSettings` 路由/入口与 `--app-*` token 即可恢复到纯浅色界面；不涉及持久化 schema 或 daemon。
- 本变更的代码主体已在当前分支合入；任务清单用勾选项记录已完成项与待补验证/后续适配项。

## Open Questions

（无）
