# Design: 抽离用户协议到 landing-page

## Context

- 首次运行协议在 `packages/ui/src/renderer/src/page/FirstRunReadme/index.vue`，用 Vue 3 + Element Plus。
- NSIS 安装器在 `<path-to-nsis-modern-ui-demo>`（`geekgeekrun` 分支），协议窗口由
  `AgreementWindow.cpp` 写入 `$PLUGINSDIR\agreement.html`，WebView2 优先、IE11 兜底；原生「同意」
  按钮调用网页全局 `window.checkAgreement()`，`true` 才关闭。
- geekgeekrun 已有 `scripts/build-nsis-installer.ps1` 从 demo 仓库构建安装包。
- 首次运行标志文件：`~/.geekgeekrun/storage/ui-first-launch-notice-flag`（`first-launch-notice-window.ts`）。

## Goals / Non-Goals

**Goals**
- 一份条款正文，两处消费（应用首启、安装器），改一处即同步。
- 构建产物能在 IE11 与 Chromium 中打开，单文件、离线。
- 应用首启继续保留「退出程序 / 我同意」两个原生按钮与既有 IPC/标志文件语义。
- 安装器构建通过参数接收页面，NSIS 仓库不再维护产品条款。

**Non-Goals**
- 不把协议页做成可任意路由的站点；只有 `#/term-of-use`。
- 不改 NSIS 的 WebView2/IE 双后端与 `checkAgreement` 契约。
- 不做多语言（沿用现状中文；NSIS 英文界面也显示中文条款）。

## Decisions

### D1：Vue 2.7 + Vite 5 + `@vitejs/plugin-vue2` + `@vitejs/plugin-legacy`
Vue 2.7 是最后支持 IE11 的 Vue；`@vitejs/plugin-vue2` 与 Vite 5 兼容。legacy 构建用
`@vitejs/plugin-legacy`（`targets: ['ie >= 11']` + core-js），现代浏览器走 module 分支。
**拒绝**：沿用 Vue 3（IE11 不支持）；手写 ES5 页面（条款与状态逻辑会再次分叉）。

### D2：构建产物为 `page.html` + 相对 `assets/**`（多文件）
最初计划用 `vite-plugin-singlefile` 内联成单文件。实测它在 legacy 分支上只内联现代 chunk：
`@vitejs/plugin-legacy` 注入的 `System.register` 分块（`polyfills-legacy-*.js`、
`page-legacy-*.js`）仍在外部，且 legacy entry 用 `data-src` + `System.import` 加载，无法用简单
的字符串替换内联。改用多文件产物：`base: './'`，NSIS 把皮肤里的 `agreement/` 整体解压到
`$PLUGINSDIR\agreement\`，应用把整个 `dist/` 拷进 `renderer/public/landing-page/`。
另需去掉 Vite 给 `<link rel=stylesheet>` 加的 `crossorigin`：file:// 下 Chromium 会按 CORS
拒绝该请求，表现为页面无样式。`scripts/fix-file-protocol.mjs` 负责这一步。
**拒绝**：单文件内联（legacy 分块不可靠）；强制 IE 只跑一个非 module 构建（会丢掉现代浏览器路径）。

### D3：路由 `/` 重定向到 `/term-of-use`
NSIS 原生侧只在页面 URL 后追加 `#/term-of-use` 前也能工作；应用 iframe 显式带 hash。根重定向
兜住「宿主直接打开 page.html」的情况。

### D4：`window.checkAgreement` 由协议组件在 `mounted`/`beforeDestroy` 赋值/置空
安装器 IE/WebView2 后端按同步返回值判定；组件卸载时置 `null`，契约文档写明「不存在按 false」。
校验逻辑抽到框架无关的 `src/agreement.ts`，用布尔数组 + `unread` 映射实现高亮，便于单测。

### D5：iframe 宿主用 `postMessage`，不用 `contentWindow.checkAgreement()`
生产环境两层都是 `file://`，Chromium 把每个 file 文档视为独立不透明源，直接跨文档调用会抛
SecurityError。`postMessage` 跨源可用。外层发送 `geekgeekrun:check-agreement`，iframe 回
`geekgeekrun:agreement-result { ok }`；外链点击也走 `geekgeekrun:open-external`，由外层走既有
`open-external-link` IPC。

### D6：landing-page 产物通过 `renderer/public/landing-page/` 进入应用
`electron-vite` 的 renderer root 是 `src/renderer`，`public/` 会被原样复制到 `out/renderer/` 并由
dev server 提供。UI 的 `run-build-workspace-deps.mjs` 增加一步：构建 landing-page 并拷贝到
`src/renderer/public/landing-page/page.html`（该目录 gitignore）。iframe 用相对地址
`landing-page/page.html#/term-of-use`，dev（http）与打包（file）都成立。
**拒绝**：直接 iframe 绝对 `file://` 路径（dev 下 http 页面不能 frame file）；把页面塞进 asar
再解包（多一层配置）。

### D7：NSIS 构建参数 `-AgreementPage`
`scripts/build.ps1` 新增参数，传给 CMake 缓存变量 `AGREEMENT_PAGE`；`pack-skin.ps1` 新增
`-AgreementPage`，在皮肤 `agreement/page.html` 存在同名时**覆盖**，并跳过 demo 的
`agreement/2052.html`、`1033.html`（外部页面已含正文）。`AgreementWindow::WritePage` 改为
「有语言片段才拼 `{{body}}`，否则整页即成品」，并给 URL 追加 `#/term-of-use`。
geekgeekrun 的 `build-nsis-installer.ps1` 在打包前构建 landing-page 并传入该参数。

### D8：安装器写标志文件的时机与静默安装
`installer.nsi` 在 `DuiInstaller::ShowWelcome` 返回 `next` 后置 `$AgreementAccepted 1`；
安装成功收尾时，若非静默（`${IfNot} ${Silent}`）且 `$AgreementAccepted == 1`，创建
`$PROFILE\.geekgeekrun\storage\` 并写入 `ui-first-launch-notice-flag`（内容为产品版本）。
静默安装不会经过 `ShowWelcome`，因此天然不写。卸载时该文件属于 `~/.geekgeekrun`，随
`dataDirs` 的「删除所有配置」一起删除；保留配置时保留。

## Risks / Trade-offs

- **IE11 兼容靠构建而非运行时验证**：本机无法直接跑 IE11，需用 NSIS 的 IE 兜底后端（Windows 上）
  或静态检查（无 ES6 语法、无外部资源）兜住。未在 Windows 实跑前不算完成。
- **Vue 2 已 EOL**：仅用于这一页，逻辑很薄；换来的是一份能在 IE11 跑的组件化页面。
- **dev 下 landing-page 不热更新**：改条款后需重启 `pnpm dev`（或重跑 pre-step）；在 README/任务中注明。
- **两层 file:// 的 CSP**：父页面 `default-src 'self'` 可能拦住 iframe，需补 `frame-src 'self' file:`。

## Migration Plan

1. 新增包与构建；应用首启切 iframe（行为等价，标志文件语义不变）。
2. NSIS 仓库按 speckit 流程落地 `-AgreementPage`、`WritePage` 兼容与标志文件写入。
3. geekgeekrun 打包脚本接入；未传 `-AgreementPage` 的 demo 构建仍可用自带示例页。
4. 回滚：应用首启回退到内置页面；安装器删除参数即回到 demo 自带协议。

## Open Questions

- 安装器升级（`$LegacyFound == 1`）时协议被跳过，是否也要补写标志文件？本变更按「只有显式同意
  才写」，升级用户仍由应用首启兜住；若后续要求升级也不弹，再在 `DuiAgreementCheck` 的 skip
  分支补写。
