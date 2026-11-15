## Purpose

用 Element UI 2 还原协议页的既有视觉与交互，并让协议中的外链在程序界面与安装器中都能用系统浏览器打开。

## ADDED Requirements

### Requirement: 使用 Element UI 呈现协议页

协议页 MUST 使用 Element UI 2（Vue 2 版本）的 `el-checkbox-group`、`el-checkbox`、`el-link` 以及
Element UI 的 message 样式 呈现条款、外链与未勾选提示；MUST 保持与此前首次运行协议界面一致的布局与反馈：
内容区最大宽度 880px、每条条款左侧 4px 橙色竖条 + 浅橙底色表示未勾选、勾选后文字降低透明度、
提示文案为「您还有{N}条没有读完，读完就打勾标记一下吧」。每个复选框 MUST 暴露
`aria-label="条款 N"`。页面 MUST 继续在 IE11 标准模式下可用（legacy 构建 + core-js polyfill）。

#### Scenario: 渲染 10 条 Element UI 复选框

- **WHEN** 宿主打开 `page.html#/term-of-use`
- **THEN** 页面渲染 10 条 `el-checkbox`，每条带 `aria-label="条款 1"`…`"条款 10"`，并与标题、说明一起显示

#### Scenario: 未勾选时点击同意

- **WHEN** 只勾选了 3 条，宿主调用 `window.checkAgreement()`
- **THEN** 返回 `false`，7 条未勾选项出现橙色左边框与浅橙底色，Element UI 的 message 显示「您还有7条没有读完，读完就打勾标记一下吧」

#### Scenario: 勾选已高亮条款

- **WHEN** 用户勾选一条处于高亮的条款
- **THEN** 该条高亮立即消失；取消勾选不会重新高亮

#### Scenario: 外链使用 Element UI 链接

- **WHEN** 查看第一条条款中的《BOSS直聘用户协议》
- **THEN** 它由 `el-link` 呈现，颜色与 Element UI 主色一致

### Requirement: 协议外链在两种宿主中打开

点击协议中的外链 MUST 用系统默认浏览器打开目标 URL，且协议页 MUST NOT 导航离开、勾选状态 MUST NOT 改变。
页面被 iframe 嵌入时（程序首次运行）MUST 向父窗口发送
`{ type: 'geekgeekrun:open-external', url }`；页面位于顶层时（安装器）MUST 导航到
`ggr-open-external:<url>`，由安装器宿主拦截打开。页面 MUST 只转发 `http://` / `https://` URL。

#### Scenario: 程序首次运行界面点击链接

- **WHEN** 首启 iframe 中的用户点击《BOSS直聘用户协议》
- **THEN** iframe 向父窗口发送 `geekgeekrun:open-external`，外层调用既有 `open-external-link` IPC

#### Scenario: 安装器点击链接

- **WHEN** 安装器协议窗口中的用户点击《BOSS直聘用户协议》
- **THEN** 页面导航到 `ggr-open-external:https://about.zhipin.com/agreement/`，安装器宿主取消导航并用系统浏览器打开该 URL

#### Scenario: 非 http(s) URL

- **WHEN** 页面尝试把非 http(s) 地址交给宿主
- **THEN** 宿主不打开、页面不导航

### Requirement: 校验契约保持不变

`window.checkAgreement()` MUST 仍在协议组件挂载时赋值、卸载时置空；全部勾选返回 `true` 且无副作用，
否则返回 `false`。`#/term-of-use` 路由与 `ggr-open-external` 之外的现有消息契约 MUST 保持不变。

#### Scenario: 全部勾选

- **WHEN** 10 条全部勾选，宿主调用 `window.checkAgreement()`
- **THEN** 返回 `true`，无提示、无高亮

#### Scenario: 组件卸载

- **WHEN** 协议组件被销毁
- **THEN** `window.checkAgreement` 被置空，消息监听被移除
