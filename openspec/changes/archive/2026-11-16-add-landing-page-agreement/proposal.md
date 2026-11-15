## Why

用户协议（首次运行必读）目前只存在于 Electron 渲染进程的 `FirstRunReadme` 页面里，NSIS 安装包则
另维护一份 `ui/skin/agreement/page.html` + 语言片段。同一份条款被抄成两份，改一次要改两处，且
安装包那份是给 IE11/WebView2 用的纯 ES5 页面，与 Vue 3 页面无法复用。

现在安装包已迁移到 nsis-modern-ui-demo，安装器在安装前弹出协议窗口（`window.checkAgreement()`
契约已就绪）。把协议抽成一个独立、可被安装器与首次运行界面共同消费的包，是消除双份维护、保证
两处条款永远一致的最小改动。

## What Changes

- 新增 `@geekgeekrun/landing-page`：Vite + Vue 2.7 构建，`#/term-of-use` 路由，构建产物为
  `page.html` + 同目录相对 `assets/**`（现代/legacy 两套 JS + CSS，无网络或绝对路径引用），
  兼容 IE11（legacy 构建 + core-js polyfill）。
- 把 `FirstRunReadme` 的 `.first-run-readme__inner-outer` 条款内容迁入该包；组件挂载时设置
  `window.checkAgreement()`、卸载时置空；未全部勾选时高亮 + toast + 滚动，返回 `false`。
- 首次运行界面改为 iframe 加载 `landing-page/page.html#/term-of-use`；外层保留「退出程序 / 我同意」
  按钮，经 `postMessage` 调 iframe 内的 `checkAgreement()`，仅返回 `true` 才发同意 IPC。
- 构建链路：`landing-page` 构建产物进入 UI 的 `renderer/public/landing-page/`，开发与打包都从
  相对路径加载；NSIS 打包通过参数把同一份 `page.html` 注入皮肤，不在 NSIS 仓库里维护条款正文。
- **BREAKING**（仅对安装器构建）：`nsis-modern-ui-demo` 的 `build.ps1` 新增 `-AgreementPage`；
  geekgeekrun 的 `build-nsis-installer.ps1` 总会传入该参数。不传时仍用 demo 自带的示例协议。
- 安装器在用户点击同意后创建 `~/.geekgeekrun/storage/ui-first-launch-notice-flag`
  （静默安装不创建），使首次运行不再重复弹协议。

## Capabilities

### New Capabilities
- `landing-page`: 独立用户协议页面的路由、条款勾选契约、IE11 兼容与构建产物形态。

### Modified Capabilities
- `desktop-app`: 「首次启动协议门槛」的载体从内置 Vue 3 页面改为 iframe 加载独立 landing-page；
  同意判定经 `postMessage` 调用 `window.checkAgreement()`；标志文件可由安装器预先写入。

## Impact

- **代码**：新增 `packages/landing-page/**`；改 `packages/ui/src/renderer/src/page/FirstRunReadme/**`、
  `packages/ui/electron.vite.config.ts`、`packages/ui/scripts/run-build-workspace-deps.mjs`、
  `packages/ui/scripts/build-nsis-installer.ps1`；NSIS 仓库改 `scripts/build.ps1`、
  `scripts/pack-skin.ps1`、`ui/CMakeLists.txt`、`ui/src/app/AgreementWindow.cpp`、`installer/installer.nsi`。
- **依赖**：新增 `vue@2.7`、`vue-router@3`、`@vitejs/plugin-vue2`、`@vitejs/plugin-legacy`、
  `core-js`、`terser`、`vite-plugin-singlefile`（仅 landing-page）。
- **行为**：两处协议正文同源；安装完成后的首次运行不再重复弹窗（静默安装除外）。
- **验证**：landing-page 单测（勾选/高亮/postMessage 契约）；UI 单测改 iframe 包装；
  `pnpm verify`、`pnpm test:unit`、UI 构建；Windows 上实跑安装包验收（不具备条件则标注）。
