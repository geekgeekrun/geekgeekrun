# Tasks: 协议页改用 Element UI 并打通外链

## 1. 依赖与入口

- [x] 1.1 `packages/landing-page/package.json` 增加 `element-ui@2.15.x`；`pnpm install`
- [x] 1.2 `src/main.ts`：引入 Element UI 与 theme-chalk CSS，`Vue.use(ElementUI)`

## 2. 协议组件

- [x] 2.1 `TermOfUse.vue`：改为 `el-checkbox-group` / `el-checkbox` / `el-link`，以及 Element UI 的 message 样式；
      保留标题、说明、10 条条款、`window.checkAgreement` 与消息监听
- [x] 2.2 样式：`::v-deep` 还原 880px、4px 橙边 + 浅橙底、勾选后 `opacity: .6`；
      给 `.el-checkbox__original` 补 `aria-label="条款 N"`
- [x] 2.3 外链：首条用 `el-link`；iframe 内 `postMessage`，顶层导航到 `ggr-open-external:<url>`；
      只允许 http(s)
- [x] 2.4 移除手写复选框/toast 相关代码与样式，保留 `agreement.ts` 纯逻辑与单测

## 3. 验证

- [x] 3.1 `pnpm --filter @geekgeekrun/landing-page build` + `check-build`
- [x] 3.2 Chromium `file://` 检查：10 条、样式、`checkAgreement()` false→true
- [x] 3.3 安装器 WebView2 / IE：Element UI 渲染、勾选/高亮/提示、外链 URL 文件断言
      （宿主改动见 nsis-modern-ui-demo `specs/010-agreement-external-links`）
- [x] 3.4 针对性单测与 `openspec validate add-element-ui-to-agreement --strict`
- [x] 3.5 文档：landing-page README 补充 Element UI 与外链约定


## 验证记录

- `pnpm --filter @geekgeekrun/landing-page build`：Element UI 2.15.14；legacy chunk 约 1.22 MB
  （gzip 310 KB），CSS 240 KB（gzip 37 KB），图标字体随 assets 输出。
- Chromium `file://`：10 条 `.el-checkbox`、aria-label 条款 1–10、未勾选时 10 条高亮 +
  Element UI message 文案、全选后 `checkAgreement()` 返回 `true`。
- iframe 宿主：点击链接，父窗口收到 `{type:'geekgeekrun:open-external', url:'https://about.zhipin.com/agreement/'}`。
- 安装器 WebView2 / IE：Element UI 渲染、高亮/提示、外链 URL 文件断言均通过（见 010）。
- 注意：`$message` 在 Vite 的 CJS 打包下挂载为注释节点（UMD 下正常），改用 Element UI 的
  `.el-message` 样式内联提示；视觉一致。
