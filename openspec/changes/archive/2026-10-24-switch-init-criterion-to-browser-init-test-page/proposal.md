## Why

前两次把「首次初始化完成」的判据放在 Cookie 格式检查 / 登录状态检查上，靠的是**间接信号**：cookie 合法、接口返回了用户信息。它们都证明不了「浏览器本身真的能渲染页面」。

用户要求换成**直接验证**：在「Puppeteer 可执行程序检查」与「Cookie 格式检查」之间插入一步「浏览器初始化测试页面访问」——浏览器打开本程序自带的测试页，读页面上约定的标记字符串；读到才算初始化成功，然后关掉页面。

## What Changes

- 新增测试页 `packages/ui/resources/browser-init-test.html`，内含
  `<strong id="geekgeekrunBrowserInitResult">GEEKGEEKRUN_BROWSER_INIT_DONE_FLAG</strong>`。
- 新增校验工具 `packages/utils/browser-init-test.mjs`：把测试页复制到临时目录、用 `file://` 打开、读 `#geekgeekrunBrowserInitResult` 的文本并与标记比对，随后关闭页面、删除副本。
- 步骤清单插入 `browser-init-test`（「浏览器初始化测试页面访问」），位置在 puppeteer 检查之后、cookie 检查之前。
- 两个 worker 在浏览器启动成功后立即执行该测试；**通过 = 首次初始化完成**（此后不退避、不征询），**失败视为启动失败**（计入退避与征询）。
- 原来挂在 Cookie/登录检查上的「初始化完成」标记全部移除。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `browser-automation`：把「首次初始化完成」的判据改为「浏览器初始化测试页面访问通过」，并补充测试页内容与失败处置的 scenario。

## Impact

- 新增：`resources/browser-init-test.html`、`utils/browser-init-test.mjs`（含类型与单测）。
- 改动：步骤清单（+1 步）、自动开聊核心包的启动流程、已读不回 worker 的启动闭包、初始化标记的触发点。
- 打包：`resources/**` 已在 `asarUnpack` 中，测试页会随包发出。
