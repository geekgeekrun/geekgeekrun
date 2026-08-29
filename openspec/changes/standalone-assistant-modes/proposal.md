## Why

三个 worker 入口（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`、`READ_NO_REPLY_AUTO_REMINDER_MAIN`、`LAUNCH_BOSS_SITE`）都 `import { app, dialog } from 'electron'`。逐处核对之后，它们用 Electron 只做三类事：

| 用法 | 出现处 | 实质 |
|---|---|---|
| `dialog.showMessageBox(...)` | 开聊 ×2、已读不回 ×4、站点注入 ×1 | 纯粹的模态提示，最多需要一个「确定 / 取消」的回值 |
| `configWithBrowserAssistant()` / `loginWithCookieAssistant()` | 三个入口共 5 处 | 在 worker 进程里**就地创建 BrowserWindow** |
| `app.exit()` / `app.whenReady()` / `window-all-closed` preventDefault / `initPublicIpc()` | 各入口开头与退出点 | 只是为了让这个进程**有资格开窗**而存在的 Electron 样板 |

也就是说，**worker 没有一处真正需要 Electron 的能力**——它只是需要一个向用户说话的出口。而正是这个出口，让 worker 必须是一个 Electron 应用，从而堵死了「Runner 可以跑在 Node / Bun / Deno 上」这条路。

与此同时，五个助手（浏览器助手、Cookie 助手、简历编辑、LLM 配置、已读不回模拟复聊）的 `ipcMain.handle` 全部挤在一个 611 行的 `initIpc()` 里，且依赖 `parent: mainWindow, modal: true`——脱离主窗口根本起不来。

本变更是 P5，把这两件事**用同一个方案一次解决**：助手各自成为可独立启动的 `--mode`，而 worker 需要弹窗或需要用户动手时，不再自己开窗，改为请求守护进程起一个 UI 进程并等它的结果。**`--mode` 化的助手就是 worker 的 UI 出口。**

做完之后 worker 是一段纯 Node 脚本，P6 的硬前置随之消失：**Runner 运行时与 UI 运行时就此分离**——UI 进程永远是 Electron，Runner 想跑在什么上都行。

## What Changes

- **六个模式**：`browserAssistant`、`cookieAssistant`、`resumeEditor`、`llmConfig`、`readNoReplyLlmMock`，外加**新增的通用 `messageBox`**（`commonJobConditionConfig` 顺手一起）。`messageBox` 是 `dialog.showMessageBox` 的替身，让 worker 不必为了弹一句「未找到可用的浏览器」而把自己变成一个 Electron 应用。
- **拆 `initIpc()`**：每个助手拆成 `features/<name>/{window,ipc,standalone}.ts`；`registerXxxIpc()` 幂等（先 `removeHandler` 再 `handle`），窗口 `closed` 时注销。
- **`parent` / `modal` 从必填变可选**：独立模式下没有 `mainWindow`。`cookieAssistantWindow.ts` 已有 `modal: !!parent` 的先例，其余对齐。
- **worker 的 UI 出口改成 spawn**：
  - `dialog.showMessageBox(opt)` → `--mode=messageBox`，选项经临时文件传入，用户的选择经结果回传；
  - `configWithBrowserAssistant({ autoFind: true })` → `--mode=browserAssistant --auto-find`；
  - `loginWithCookieAssistant()` → `--mode=cookieAssistant`；
  - `app.exit(code)` → `process.exit()`；
  - `app.whenReady()` / `window-all-closed` / `initPublicIpc()` 在 worker 里**整段删除**。
- **由守护进程代为 spawn，而不是 worker 自己 spawn**：新增会挂起的 `POST /api/ui-requests`，一直等到窗口关闭才带结果返回。这样 UI 进程也是一个 task，纳入 P2 的归属与清理；否则 worker 被强杀时它开出来的窗口会变成孤儿。
- **结果回传两条路**：给发起方（worker）的，随挂起的请求响应返回；给旁观者（运行中的主 UI）的，经事件通道广播实时刷新。
- **三类调用方共用同一套入口**：用户手动启动、worker 请求、MCP 唤起——没有第二份实现。
- **不做**：不改任何助手的**界面与业务逻辑**（保存什么、校验什么一字不变）；不动 `DOWNLOAD_DEPENDENCIES`（它已经是独立进程，只是走 fd 3 而非 EventHub，收编到统一出口留待 P8）；不引入新的运行时（P6）。

## Capabilities

### New Capabilities

- `standalone-ui-modes`: 界面模式的独立启动契约——每个助手可脱离主窗口作为独立进程启动、其生命周期与结果回传、重复启动的幂等聚焦，以及任务进程与界面之间的「UI 请求」协议（请求挂起、结果返回、双向孤儿处置）。

### Modified Capabilities

- `daemon-service`: 新增 UI 请求端点——任务请求界面、守护进程代为派生 UI 进程、请求挂起直到界面关闭、结果随响应返回。
- `desktop-app`: 「首次启动协议门槛与模态窗口惯用法」requirement 更新——模态惯用法中的 `parent` / `modal` 由必填改为可选，独立模式下的助手窗口没有父窗口。
- `session-login`: 「BOSS 登录助手窗口与子进程编排」requirement 更新——该助手 SHALL 可作为独立模式启动，并可由任务进程经守护进程唤起；窗口尺寸、fd-3 采集回传、Promise 决议语义均不变。
- `llm-integration`: 「LLM 配置窗口与模拟测试窗口」requirement 更新——两个窗口的「模态子窗」描述改为「独立模式下无父窗口」，其余（尺寸、校验规则、回退链路复用、handler 注销时机）一字不变。

## Impact

- **改动最重**：`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts`（611 行拆分）、三个 worker flow（摘除 Electron 依赖）、`packages/ui/src/main/index.ts`（新增 mode 分发）、`packages/ui/src/main/window/*.ts`（parent/modal 可选）。
- **新增**：`--mode=messageBox` 的窗口与页面、`packages/daemon` 的 UI 请求端点。
- **测试**：新增静态断言「三个 worker 入口及其传递依赖不出现 `from 'electron'`」——这是本变更成败最直接的判据，也是 P6 的准入条件；新增 E2E 覆盖独立启动、重复启动幂等、worker 弹窗走独立进程、worker 唤起 cookie 助手。
- **合并顺序**：本变更依赖 P2 的 argv 转发（第二实例不再丢弃参数）与归属模型（UI 进程作为 task 被清理）。
- **风险**：中高。`initIpc()` 的拆分面很大，且 handler 注册时机与窗口生命周期耦合；`messageBox` 要覆盖现有 7 处调用的全部选项组合。
- **后续解锁**：P6（Runner 运行时可插拔）——本变更是它的**硬前置**。
