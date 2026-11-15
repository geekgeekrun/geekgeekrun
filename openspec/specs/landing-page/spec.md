# landing-page Specification

## Purpose
提供一份独立的、可直接以 `file://` 打开的「用户协议」网页，供 NSIS 安装器与 Electron 首次运行界面
以同一份构建产物呈现，并通过稳定脚本契约把「是否全部勾选」的判定交给宿主。

## Requirements

### Requirement: 独立协议页面与路由

系统 SHALL 以独立包 `@geekgeekrun/landing-page` 提供用户协议页面，页面 MUST 通过 hash 路由
`#/term-of-use` 访问；访问根路由 `/` 时 MUST 重定向到 `#/term-of-use`。页面内容 MUST 与首次运行
必读条款一致：欢迎标题、说明文字，以及 10 条带复选框的条款（含 BOSS 直聘协议外链）。

#### Scenario: 宿主以根路径打开

- **WHEN** 宿主打开 `page.html`（不带 hash）
- **THEN** 页面重定向到 `#/term-of-use` 并显示完整条款

#### Scenario: 宿主以约定路由打开

- **WHEN** 宿主打开 `page.html#/term-of-use`
- **THEN** 页面直接显示完整条款，无需二次跳转

### Requirement: 条款勾选与校验契约

页面 MUST 在协议组件挂载时把校验函数赋给全局 `window.checkAgreement`，并在卸载时置空（`null`）。
该函数 SHALL 在全部条款已勾选时返回 `true` 且无副作用；否则 MUST 为每条未勾选条款添加
`highlight` 标记、显示「您还有{N}条没有读完，读完就打勾标记一下吧」提示（约 3 秒后消失）、把第一条
未勾选条款滚动到可见区域，并返回 `false`。勾选一条高亮条款 MUST 立即清除该条高亮；取消勾选
MUST NOT 产生高亮。

#### Scenario: 全部勾选后调用

- **WHEN** 10 条条款全部勾选，宿主调用 `window.checkAgreement()`
- **THEN** 返回 `true`，页面不出现任何高亮或提示

#### Scenario: 部分勾选后调用

- **WHEN** 只勾选了 3 条，宿主调用 `window.checkAgreement()`
- **THEN** 返回 `false`，未勾选的 7 条被高亮，提示显示「您还有7条没有读完，读完就打勾标记一下吧」

#### Scenario: 勾选已高亮条款

- **WHEN** 某条处于高亮状态，用户勾选它
- **THEN** 该条高亮立即消失，其它条款不受影响

### Requirement: iframe 宿主消息契约

页面被 iframe 嵌入时 MUST 支持以下 `postMessage` 消息（`type` 字段）：
`geekgeekrun:check-agreement`（调用校验并回复 `geekgeekrun:agreement-result`，携带 `ok` 布尔值）
与 `geekgeekrun:open-external`（携带 `url`，由宿主用系统浏览器打开）。页面 MUST NOT 因点击外链
而导航离开协议页。组件卸载时 MUST 移除消息监听。

#### Scenario: 外层页面请求校验

- **WHEN** 父窗口向 iframe 发送 `geekgeekrun:check-agreement`
- **THEN** 页面调用 `window.checkAgreement()`，并向父窗口回复
  `{ type: 'geekgeekrun:agreement-result', ok: <boolean> }`

#### Scenario: 点击 BOSS 协议外链

- **WHEN** 用户在条款中点击《BOSS直聘用户协议》链接
- **THEN** 页面阻止默认导航，并在被嵌入时向父窗口发送
  `{ type: 'geekgeekrun:open-external', url: 'https://about.zhipin.com/agreement/' }`

### Requirement: 安装器与 IE11 兼容的构建产物

构建 MUST 产出 `page.html` 及与其同目录的相对资源（现代/legacy 两套 JS 与 CSS），所有资源引用
MUST 是相对路径且 MUST NOT 指向网络或绝对路径；`page.html` MUST 使用
`<meta http-equiv="X-UA-Compatible" content="IE=edge">`、UTF-8 声明与 Mark-of-the-Web 注释，并在
IE11 标准模式下可运行（ES5 语法 + core-js polyfill）。资源标签 MUST NOT 带 `crossorigin`
（`file://` 下 Chromium 会按 CORS 拒绝样式）。页面 MUST NOT 依赖 CSS 自定义属性、CSS Grid 或
`gap` 等 IE11 不支持的特性。

#### Scenario: 在 IE11 中打开构建产物

- **WHEN** 安装器的 IE 兜底后端以 `file://` 打开 `page.html#/term-of-use`
- **THEN** 条款正常渲染、可滚动、可勾选；调用 `window.checkAgreement()` 返回布尔值

#### Scenario: 构建产物无外部依赖

- **WHEN** 检查 `page.html` 的 script/link 引用
- **THEN** 每个引用都是同目录相对路径且对应文件存在，不含网络 URL 或绝对路径；仅条款文本可能包含外链
