# Design: 协议页改用 Element UI 并打通外链

## Context

- 协议页是 Vue 2.7 + Vite 的独立包，产物以 `file://` 载入安装器，也以 iframe 载入 Electron 首启界面。
- 此前首启界面用 Element Plus（Vue 3）；用户在 Windows 安装器里看到的是手写复选框，视觉与桌面端不一致。
- 安装器宿主会取消协议页的一切后续导航；页面当前只把外链 `postMessage` 给父窗口，顶层没有父窗口，
  所以链接无反应。

## Goals / Non-Goals

**Goals**
- 用 Element UI 2 还原此前协议 UI；IE11 仍可运行。
- 协议中的外链在安装器与程序界面都能用系统浏览器打开，协议窗口不跳转。
- 保持 `window.checkAgreement()`、路由与构建产物形态不变。

**Non-Goals**
- 不重写协议文案；不引入 Element Plus（Vue 3）。
- 不在页面里直接 `window.open`（安装器会拦截，且 IE11 行为不一致）。

## Decisions

### D1：Element UI 2 全量引入
在 `main.ts` 中 `Vue.use(ElementUI)` 并引入 `element-ui/lib/theme-chalk/index.css`。全量引入比按需
注册少一层构建配置，组件行为与文档一致；未压缩体积增加数百 KB，LZMA 后对安装包可接受。
**拒绝**：按需引入（要维护组件/样式清单，且 message 的样式依赖容易漏）。

### D2：组件与样式
条款用 `el-checkbox-group v-model="checkedLabels"` + `el-checkbox :label="index"`；第一条的
BOSS 链接用 `el-link @click.stop.prevent`；未勾选提示用 Element UI 的 `.el-message` 样式内联呈现（`$message` 在 Vite 的 CJS 打包下挂载成注释节点，不能用）。
高亮样式通过 `::v-deep` 作用到 `.el-checkbox`（Element UI 2 的类名），保留原有的 4px 橙边、
浅橙底、勾选后 `opacity: .6`。`mounted`/`updated` 后给 `.el-checkbox__original` 补
`aria-label="条款 N"`（Element UI 不直接透传该属性）。

### D3：外链分流
- `window.parent !== window` → 程序界面 iframe：`parent.postMessage({ type: 'geekgeekrun:open-external', url })`，
  外层已有 `open-external-link` IPC。
- 顶层 → 安装器：`location.href = 'ggr-open-external:' + encodeURI(url)`。不依赖 UA 嗅探；
  WebView2 的 `NavigationStarting` 与 IE 的 `BeforeNavigate2` 都会把它当成一次可拦截的导航。
  宿主实现见 nsis-modern-ui-demo `specs/010-agreement-external-links`。

### D4：只转发 http(s)
页面只允许 `http://` / `https://` 进入外链分支；宿主再做一次校验，防止页面被篡改后打开任意协议。

## Risks / Trade-offs

- Element UI 2 对 IE11 的支持是官方承诺但版本较老；通过安装器 IE 后端实跑确认。
- icon font 在 `file://` 下可能被 Chromium 的字体 CORS 拦住，message 的图标可能不显示；文字提示
  不受影响。复选框的勾是 CSS 画的，不依赖字体。
- 包体增大：`dist` 从约 190 KB 增至数百 KB；安装器仍远低于体积预算。

## Migration Plan

1. 先合并 landing-page 的 Element UI 与外链分流。
2. 再合并安装器宿主的外链拦截（010），两者一起发布。
3. 回滚：页面恢复手写复选框；顶层点击只 postMessage（安装器不响应），宿主改动可独立回退。
