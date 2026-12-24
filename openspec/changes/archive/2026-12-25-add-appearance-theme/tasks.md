## 1. 主题状态与主题应用

- [x] 1.1 实现 `light` / `dark` / `system` 三种外观模式状态：首次启动或存储值非法时回退 `system`，手动选择写入 `localStorage`（key `geekgeekrun-color-scheme`）。
      —— `hooks/useColorScheme.ts`；验证：切换后重载保持、清除存储后回到跟随系统。
- [x] 1.2 实现 `prefers-color-scheme` 监听（仅 `system` 模式重应用）与 `storage` 事件多窗口同步。
      —— `hooks/useColorScheme.ts`；验证：修改系统主题或从另一窗口切换后，外观在已打开窗口同步变化。
- [x] 1.3 引入 `element-plus/theme-chalk/dark/css-vars.css`，在 `main.ts` 挂载前调用 `initColorScheme()`，解析为暗色时切换 `html.dark` 与 `color-scheme`。
      —— `main.ts`、`useColorScheme.ts`；验证：暗色下 `html` 带 `dark` 类且 Element Plus 组件呈现深色变量。

## 2. 外观设置入口与页面

- [x] 2.1 新增 `/main-layout/OtherSettings` 子路由与 `OtherSettings/index.vue`，在左侧导航「全局设置」增加「其他设置」入口，页面提供「明亮 / 暗色 / 跟随系统」单选组并回显当前模式。
      —— `router/index.ts`、`page/OtherSettings/index.vue`、`LeftNavBar/GlabalConfigPart.vue`；验证：点击导航进入页面、切换选项立即生效并持久化。

## 3. 设计 token 与既有页面适配

- [x] 3.1 在 `style/public.scss` 建立 `--app-*` 应用级语义 token：`:root` 保持原浅色设计值，`html.dark` 映射到 Element Plus 深色 token 或显式暗色值。
      —— 验证：明暗切换时 token 解析到对应色值，组件不依赖单模式硬编码。
- [x] 3.2 将旧版本页面的主题相关硬编码色值替换为语义 token，并在合入 `dev` 时按「保留当前页面实现、重新套用仍适用的替换」处理冲突。
      —— 覆盖 TextDiff、JobInfoHistoryList、JobInfoSnapshot、JobSourceDragOrderer、RunningOverlay、StaticCombineBossRecommendFilter、TaskManager、BrowserAssistant、BrowserAutoFind、FirstRunReadme、LlmConfig、GeekAutoStartChatWithBoss、LeftNavBar、MainLayout、ReadNoReplyReminderLlmMock、ResumeEditor；验证：`pnpm run verify:modules` 与定向单测通过。
- [x] 3.3 修复引入暗色模式造成的浅色配色回归（`#666` 对比度、导航激活阴影、重复行/变更行高亮、边框与 footer 等），暗色映射保持原 token。
      —— 提交 `fix(ui): 修复暗色模式改动引入的浅色配色回归`；验证：同尺寸同滚动位置浅色对比原色值一致，定向单测与 typecheck 棘轮通过。

## 4. 自动化测试与验收

- [x] 4.1 为 `hooks/useColorScheme.ts` 补单元测试：无存储默认 `system`、手动选择持久化、非法值回退、`matchMedia` 变化仅影响 `system`、`storage` 事件跨窗口同步。
      —— `hooks/useColorScheme.test.ts` 12 例通过（含 `initColorScheme` 幂等、`appearance-theme:set` IPC 同步与切回跟随系统取主进程解析结果）；验证：`pnpm exec vitest run --project web packages/ui/src/renderer/src/hooks/useColorScheme.test.ts`。
- [x] 4.2 补 E2E：从左侧导航进入「其他设置」并渲染、三选一切换后 `html.dark` 与 Element Plus 外观变化、重载后保持选择、多窗口同步。
      —— 新增 `e2e/appearance-theme.spec.ts`：从导航进入设置页、明亮/暗色/跟随系统切换、localStorage 与主进程镜像、窗口背景色、正常退出重启后恢复暗色；验证：devbox 定向运行 1 例通过（多窗口同步由 `useColorScheme.test.ts` 的 storage 事件用例覆盖）。
- [x] 4.3 在相同窗口尺寸与滚动位置留存浅色/暗色改动前后截图并记录差异。
      —— devbox 走查截图留档于本机 `test-results/theme-audit`（修复前）、`theme-audit-after` / `theme-audit-standalone-after` / `theme-resume-populated-after`（修复后），不提交进仓库。
- [x] 4.4 完成 `pnpm --filter geekgeekrun-ui build` 与相关验收命令，确认无新增构建/类型错误。
      —— devbox `pnpm --filter geekgeekrun-ui build:unpack` 成功；`pnpm run verify:modules` 通过；`pnpm run verify:typecheck-ratchet` 92（基线 93）。

## 5. 后续渐进适配

- [x] 5.1 为暗色功能基线之后新增的页面与弹窗（Oobe、PromptWizard/PromptWizardPanel、MessageBox、SkillInstaller）完成暗色适配，消除暗色下大块白色/浅色区域。
      —— 已加 Oobe 暗色变量与背景覆盖、PromptWizard 页面/面板 token、MessageBox 暗色局部变量、SkillInstaller 表头/文本 token；验证：devbox 复测 `theme-audit-after` 所有页面 suspicious=0，SkillInstaller 弹窗表头/对话框均为暗色。
- [x] 5.2 评估并实现 Electron 原生标题栏/菜单的 `nativeTheme.themeSource` 同步（含主进程可读的持久化与系统主题判定）。
      —— 启动时按 `appearance-theme.json` 镜像恢复 `nativeTheme.themeSource`；切换时经 `appearance-theme:set` invoke 应用并返回真实解析结果（system 模式返回真实系统主题）；验证：`appearance-theme` E2E 断言 `themeSource/shouldUseDarkColors`，单测 6 例通过。
- [x] 5.3 修复暗色模式启动/开窗闪亮白屏（KI-51）：在 `index.html` 首帧前同步应用主题，并为所有 BrowserWindow 设置与当前主题一致的背景色（及主进程可读的主题镜像）。
      —— 新增 `public/theme-init.js`（阻塞式脚本）、主进程 `appearance-theme.ts` 镜像与全部窗口 `backgroundColor`；验证：devbox `theme-verify` 通过（镜像写入 `{"scheme":"dark"}`、切换后当前窗口背景 `#141414`、重载后首屏 `html.dark=true` 且窗口背景 `#141414`）。
- [x] 5.4 修复暗色走查发现的既有页面与隐藏区域大块白：ResumeEditor 侧栏、FirstRunReadme 协议 iframe（landing-page 主题协议）、FilterConditionViewer 原始内容区、RunningOverlay 进度条轨道。
      —— ResumeEditor 使用 `--app-resume-*` token；landing-page 支持 `?theme=dark` 与 `MESSAGE_THEME` 消息，首启/Oobe 协议 iframe 跟随主题；FilterConditionViewer/RunningOverlay 改用 token；验证：devbox 复测截图中上述区域不再出现大块白/浅色底。
