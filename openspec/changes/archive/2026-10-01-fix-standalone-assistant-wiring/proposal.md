## Why

> **回溯立项**：实现已先行落地（`cce851b` / `fa75637` / `1492fc8`），此处补齐规范工件。

用户在开发态实跑一次「自动开聊」，走到 cookie 失效需要拉登录助手那一步，**连撞四个缺陷**
（KI-17..KI-20）。四条全是 P5「助手独立模式」的装配缺口，而
`docs/refactor-review-2026-09-07.md` 一千多行的状态审查 + diff 审查**一个都没发现**。

四条依次挡在用户面前（每修一条才能看到下一条）：

1. **KI-17 · 派生出的 Electron 没有 app，弹出它自带的欢迎页。**
   守护进程派生界面进程时读环境变量 `GEEKGEEKRUN_APP_PATH` 取入口路径，读不到就回落成
   空数组——而那个变量**从来没有任何写入方**（P5 引入时注释称界面进程会写，实际没写）。
   打包模式下 argv[0] 本就是可执行文件、不需要入口路径，所以这条回落**恰好正确**，
   E2E 全绿；只有开发态会撞上。
2. **KI-18 · 助手的三个 IPC handler 一个都没注册上，点「启动浏览器」毫无反应。**
   `ipcMain.off(channel)` 少传 listener 必抛 `ERR_INVALID_ARG_TYPE`，
   而它恰好在 `loadURL()` 之后执行——窗口照常显示，注册流程却已中断。
3. **KI-19 · 独立进程没注册公共 IPC，点「确定」保存 Cookie 毫无反应。**
   `initPublicIpc()` 只在设置窗流程里调过。独立进程里没有那条流程，渲染层
   `invoke('write-storage-file')` 直接 reject，而调用处没有 catch，await 一抛就没了下文。
4. **KI-20 · 保存后不关窗，进程不退出，发起请求的任务永远挂着等。**
   关窗原本由调用方的一次性监听负责，独立进程里没有那个调用方。

**共同形状**是本项目反复出现的「写好了没接上」，但这次多了一层：
**它们都只在开发态、或只在某条真实路径上暴露**。`coverage.exclude`、类型棘轮基线、
比真货宽松的测试替身、以及「打包模式恰好不需要」这种巧合，各自挡住了一条。

## What Changes

- **入口参数的约定改为显式**：协议包新增 `spawn-contract.mjs`，界面进程**总是**写
  `GEEKGEEKRUN_UI_ENTRY_ARGS`（打包模式写 `"[]"`），守护进程读不到就**拒绝派生并报错**。
- **幂等清理改为「只清自己上一次的注册」**：不再用会抛的 `ipcMain.off(channel)`，
  也不用会误伤他人监听的 `removeAllListeners(channel)`。
- **独立模式的进程级引导收在一处**：新增 `features/standalone-bootstrap.ts`，
  注册公共 IPC + 挂 `window-all-closed`，并**跟着 `UI_ASSISTANT_MODES` 走**。
- **独立模式下保存后由助手自己关窗**；非独立模式保持原样。
- **保存失败必须可见**：渲染层补 catch 与错误提示。
- 测试替身 `ipcMain.off` 改为与 Node EventEmitter 一样严格；
  给此前零覆盖的 cookieAssistant / browserAssistant 注册补用例。

### 不做的事

- **不改打包模式的行为**。四条里有三条打包模式本就正确，本变更只是让开发态与之对齐、
  并让错误装配**说出来**而不是静默回落。
- **不给其余三个助手（messageBox / resumeEditor / readNoReplyReminderLlmMock）补关窗逻辑**
  ——它们没有「保存后应当关窗」的语义（已核实其渲染层自行 `window.close()`）。

## Capabilities

### Modified Capabilities
- `standalone-ui-modes`：独立模式的自备装配契约、幂等清理的边界、操作失败的可见性
- `daemon-service`：界面请求端点的启动参数契约

### New Capabilities
- 无（四条都是既有契约没被兑现，不是新能力）

## Impact

```
新增：
  packages/protocol/spawn-contract.{mjs,d.mts}            入口参数约定与解析
  packages/protocol/spawn-contract.test.mjs
  packages/ui/src/main/features/standalone-bootstrap.ts   独立模式进程级引导
  packages/ui/src/main/features/standalone-bootstrap.test.ts
  packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.test.ts

修改：
  packages/daemon/src/ui/ui-requests.service.ts           入口参数改为显式契约
  packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts   真的把它写进去
  packages/ui/src/main/features/{cookieAssistant,browserAssistant}/ipc.ts
  packages/ui/src/main/features/browserAssistant/window.ts
  packages/ui/src/main/utils/initPublicIpc.ts             进程内幂等
  packages/ui/src/main/index.ts                           改调 standalone-bootstrap
  packages/ui/src/renderer/src/page/CookieAssistant/index.vue      保存失败提示

依赖：无新依赖
```
