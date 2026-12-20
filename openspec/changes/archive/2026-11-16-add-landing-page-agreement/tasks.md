# Tasks: 抽离用户协议到 landing-page

## 1. 包与构建底座

- [x] 1.1 新建 `packages/landing-page`：`package.json`（`@geekgeekrun/landing-page`，ESM，
  `build` / `dev` 脚本）、`vite.config.ts`（Vue 2 插件 + legacy IE11，`base: './'`）、
  `page.html` 入口（META、MOTW 注释、`#app`、`data-geekgeekrun-landing-page` 标记）、`tsconfig.json`。
  - 偏离：产物不是单文件，而是 `dist/page.html` + `dist/assets/**`（见 design D2 的修订）。
    `vite-plugin-singlefile` 只内联现代分支，legacy 的 SystemJS 分块仍留在外部；改为整体落盘。
- [x] 1.2 `pnpm install` 落地依赖：`vue@2.7`、`vue-router@3`、`@vitejs/plugin-vue2`、
  `@vitejs/plugin-legacy`、`core-js`、`terser`（未使用 singlefile）。
- [x] 1.3 纯逻辑 `src/agreement.ts`：条款数量 / 路由 / 消息常量、`evaluateAgreement`、
  `markUnread`、`clearUnread`、`agreementToastText`；同目录单测。
- [x] 1.4 Vue 2 组件：`TermOfUse.vue`（标题、说明、10 条条款、复选框、高亮、toast、滚动）；
  `App.vue` / `router.ts`（`/` 重定向 `/term-of-use`）；`main.ts`。
- [x] 1.5 宿主契约：`mounted` 赋 `window.checkAgreement`、`beforeDestroy` 置空并移除监听；
  `postMessage` 处理 `geekgeekrun:check-agreement` / 回复 `...agreement-result`；
  外链点击发 `geekgeekrun:open-external` 且阻止导航。
- [x] 1.6 构建产物自检脚本：断言引用都是相对路径且文件存在、无网络/绝对路径资源、含 IE meta、
  MOTW、`nomodule` 与 `type=module` 两个分支，并确认 `crossorigin` 已移除（file:// 下样式会被
  CORS 拦住）。`scripts/fix-file-protocol.mjs` 负责移除 `crossorigin`。

## 2. 首次运行界面改为 iframe 宿主

- [x] 2.1 `packages/ui/scripts/run-build-workspace-deps.mjs`：构建 landing-page 并把整个
  `dist/` 拷到 `packages/ui/src/renderer/public/landing-page/`；`.gitignore` 忽略该生成目录。
- [x] 2.2 `FirstRunReadme/index.vue`：删除内置条款，改为 iframe
  （`landing-page/page.html#/term-of-use`）+ 底部「退出程序 / 我同意」；「我同意」发
  `postMessage`，收到 `agreement-result.ok === true` 才 `first-launch-notice-approve`；
  超时/非 true 保持打开；监听 `open-external` 转既有 IPC。
- [x] 2.3 `packages/ui/src/renderer/index.html` CSP 增加 `frame-src 'self' file:`。
- [x] 2.4 更新 `FirstRunReadme/index.test.ts`：覆盖「未同意不开」「收到 true 才发 IPC」
  「外链消息转 IPC」「退出程序」；删除已迁走的条款断言。

## 3. NSIS Modern UI 接入（<path-to-nsis-modern-ui-demo>，geekgeekrun 分支）

- [x] 3.1 按 speckit 流程新增 `specs/008-product-agreement-page/`：`spec.md`、`plan.md`、
  `tasks.md`，更新 `.specify/feature.json` 与 `CLAUDE.md` 的 speckit 指针。
- [x] 3.2 `scripts/build.ps1` 新增 `-AgreementPage <path>`，传给 CMake 缓存变量
  `AGREEMENT_PAGE`；`ui/CMakeLists.txt` 把它交给 `pack-skin.ps1` 并加入依赖
  （传页面目录作为 glob 依赖）。
- [x] 3.3 `scripts/pack-skin.ps1` 新增 `-AgreementPage`：以该页面所在目录整体覆盖
  `agreement/`（含 `assets/**`），并跳过仓库内 `agreement/*`（外部页面已自包含）。
- [x] 3.4 `ui/src/app/AgreementWindow.cpp`：`WritePage` 把皮肤里的 `agreement/` 全部落到
  `$PLUGINSDIR\agreement\`；缺少语言片段时整页即成品；URL 追加 `#/term-of-use`；关闭时递归清理。
- [x] 3.5 `installer/installer.nsi`：`ShowWelcome` 返回 `next` 后记录已同意；安装收尾时非静默则写
  `$PROFILE\.geekgeekrun\storage\ui-first-launch-notice-flag`（内容为产品版本）；静默不写；
  跳过协议（升级/已安装标记）不写。测试构建支持 `GGR_FLAG_DIR` 重定向。
- [x] 3.6 安装器冒烟用例：新增 `tests/smoke/ProductAgreement.Tests.ps1`（WebView2 与 IE 两种
  后端各 10 条条款、未勾选 toast/高亮、全选同意、标志文件内容；`/S` 静默安装不写标志）。
  `ABCD_PRODUCT_INSTALLER` 未设置时整文件跳过，不影响默认 demo 套件。Windows 实跑 3/3 通过。

## 4. geekgeekrun 打包链路

- [x] 4.1 `packages/ui/scripts/build-nsis-installer.ps1`：打包前构建 landing-page，把
  `packages/landing-page/dist/page.html` 以 `-AgreementPage` 传给 demo 的 `build.ps1`。
- [x] 4.2 `electron-vite build` 产物含 `packages/ui/out/renderer/landing-page/`（`build:unpack`
  尚未跑，见 5.3）。

## 5. 验证与记录

- [x] 5.1 `openspec validate add-landing-page-agreement --strict` 通过。
- [x] 5.2 `pnpm verify` 通过；`landing-page` 与 `FirstRunReadme` 定向单测通过；全量
  `pnpm test:unit` 运行结果为 1823 passed / 8 failed，8 项均与本变更无关（mcp 临时库 EBUSY、
  Windows 进程标记/信号、`MainLayout` 版本断言与既有 build-info 不一致），未触及
  `landing-page` 或 `FirstRunReadme`。
- [x] 5.3 `pnpm --filter geekgeekrun-ui build:unpack` 通过；`win-unpacked/resources/app.asar`
  内含 `out/renderer/landing-page/page.html` 与 4 个 assets 文件。
- [x] 5.4 Windows 上实跑安装包：WebView2 与 `DUI_AGREEMENT_ENGINE=ie` 两种后端各走一遍
  （未勾选高亮 / 全选同意 / 同意后标志文件存在 / `/S` 不创建）。安装包由
  `setup-agreement-test.exe`（`-TestHooks -AgreementPage`）构建。
- [x] 5.5 同步文档：`CLAUDE.md` 的包列表与前端硬规则（协议单源）；landing-page README。
