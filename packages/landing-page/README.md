# @geekgeekrun/landing-page

GeekGeekRun 的用户协议页，单独成包，供两处消费：

- **NSIS Modern UI 安装包**：把 `dist/page.html` 通过 `build.ps1 -AgreementPage` 注入皮肤，
  安装前在协议窗口加载（WebView2，IE11 兜底）。
- **Electron 首次运行界面**：`FirstRunReadme` 用 iframe 加载
  `landing-page/page.html#/term-of-use`。

## 契约

- 路由：`#/term-of-use`（根路径重定向到这里）。
- 组件：Element UI 2（Vue 2 版本）的 `el-checkbox-group` / `el-checkbox` / `el-link`；未勾选提示用
  Element UI 的 `.el-message` 样式。
- `window.checkAgreement()`：全部勾选返回 `true`；否则高亮未勾选项、显示提示并返回 `false`。
  组件挂载时赋值，卸载时置空。
- iframe 消息：`geekgeekrun:check-agreement` → `geekgeekrun:agreement-result { ok }`。
- 主题（仅应用内 iframe）：宿主在地址上加 `?theme=dark` 传初始主题，之后用 `geekgeekrun:theme { scheme: 'light' | 'dark' }` 实时切换 `html.dark`；安装器不传参数保持浅色。暗色样式只用 class 选择器，不依赖 CSS 自定义属性（兼容 IE11）。
- 外链：iframe 内发 `geekgeekrun:open-external { url }` 给父窗口；顶层（安装器）导航到
  `ggr-open-external:<encodeURI(url)>`，由宿主拦截并用系统浏览器打开。只转发 http(s)。

## 构建

```bash
pnpm --filter @geekgeekrun/landing-page build
```

产物是 `dist/page.html` + `dist/assets/**`（现代 + legacy 两套 JS，外加 CSS）。所有引用都是
同目录相对路径，不含网络或绝对路径；`scripts/fix-file-protocol.mjs` 会去掉 Vite 加的
`crossorigin`（否则 file:// 下 Chromium 会按 CORS 拒绝样式），`scripts/check-build.mjs` 在构建
末尾校验这些约束。安装器与首启 iframe 都按目录整体加载。

## IE11 约束

- 不使用 CSS 自定义属性、Grid、`gap`。
- 不引用网络字体 / 图片；Element UI 的图标字体随 `dist/assets` 一起输出。
- 逻辑代码经 `@vitejs/plugin-legacy` 转译并提供 core-js polyfill；Element UI 2 本身支持 IE11。
