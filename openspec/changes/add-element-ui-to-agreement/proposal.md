## Why

协议页从首次运行界面抽出后改成了手写复选框与样式，和桌面端此前的 Element Plus 版本视觉不一致；
同时安装器里的《BOSS直聘用户协议》链接点击无反应——页面只把外链发给 iframe 父窗口，而安装器的
WebView2/IE 宿主不会导航离开，也没有别的通道。

## What Changes

- `@geekgeekrun/landing-page` 引入 **Element UI 2**（Vue 2 版本），协议条款改用
  `el-checkbox-group` / `el-checkbox` / `el-link`，以及 Element UI 的 message 样式，还原此前 880px 内容宽、4px 橙色
  左边框高亮、勾选后降低透明度、未勾选提示等效果。
- 外链桥接：
  - iframe（程序首次运行）：继续用 `geekgeekrun:open-external` → 外层既有 `open-external-link` IPC；
  - 顶层（安装器）：点击链接导航到 `ggr-open-external:<url>`，由 NSIS 宿主拦截并交给系统浏览器，
    协议页保持不跳转。
- `window.checkAgreement()` 契约、`#/term-of-use` 路由、IE11 legacy 构建与「构建产物整体落盘」
  方式保持不变。

## Capabilities

### New Capabilities
- `landing-page`: 协议页的 Element UI 呈现、外链在两种宿主中的打开方式与既有校验契约。

### Modified Capabilities
（无）

## Impact

- **代码**：`packages/landing-page/**`；UI 首启 iframe 无需改动（外链消息契约未变）；NSIS 宿主另见
  nsis-modern-ui-demo 的 `specs/010-agreement-external-links`。
- **依赖**：landing-page 新增 `element-ui@2.15.x`。
- **体积**：Element UI 增加约数百 KB 未压缩体积，LZMA 后对安装包影响可接受。
- **验证**：landing-page 单测、Chromium `file://` 页面检查、安装器 WebView2/IE 外链用例。
