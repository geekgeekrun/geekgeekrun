> **回溯立项（2026-10-01）**：实现已先行落地，本文件按实际改动逐条回填，
> 不是先写后做。三个实现提交：`3b9c185`（KI-17）、`d8bf33e`（KI-18）、
> `ac56399`（KI-19 + KI-20）。

## 1. KI-17 · 派生界面进程的入口参数（`3b9c185`）

- [x] 1.1 核实 `GEEKGEEKRUN_APP_PATH` **从无写入方**
      —— `git log -S` 全历史确认；并在用户当时运行着的守护进程上实测
      （`ps eww -p <pid>` 只有 `NODE_ENV` 与 `GEEKGEEKRUN_HOME`）
- [x] 1.2 协议包新增 `spawn-contract.mjs` + `.d.mts`：
      `UI_ENTRY_ARGS_ENV_KEY` 与 `parseUiEntryArgs()`（见 design D1）
- [x] 1.3 守护进程改取协议包的解析；读不到抛错**拒绝派生**，不再回落空数组
- [x] 1.4 `launch-daemon.ts` 真的把它写进子进程 env，**打包模式也写**（`"[]"`）
- [x] 1.5 删除 `GEEKGEEKRUN_APP_PATH` 的全部残留
- [x] 1.6 协议包 7 例；daemon 侧 3 例（开发模式入口路径在 `--mode` 之前 /
      打包模式不传 / 缺失时拒绝派生且不 spawn）
- [x] 1.7 UI 侧 3 例（`launchDaemon` 确实写了那个变量）——**这是此前缺的那根线**；
      已验证去掉修复后其中 2 例转红

## 2. KI-18 · `ipcMain.off(channel)` 少传 listener 必抛（`d8bf33e`）

- [x] 2.1 核实 `off(channel)` 抛 `ERR_INVALID_ARG_TYPE`（Node EventEmitter 语义）
- [x] 2.2 核实四处调用点：cookieAssistant ×3、browserAssistant ×1，
      均由 P5 的 `a666a16` 引入
- [x] 2.3 改为「只清自己上一次的注册」（模块级 lastRegistration，见 design D2）
- [x] 2.4 **不**改成 `removeAllListeners(channel)`——会误伤
      `login-with-cookie-assistant.ts` 在 `cookie-saved` 上的一次性监听
- [x] 2.5 测试替身 `ipcMain.off` 改为与 Node 一样严格（design D6）
- [x] 2.6 给此前零覆盖的两个助手注册补 8 例，含「不误伤他人监听」一条
- [x] 2.7 已验证退回旧写法时 5 例转红，报的正是 `ERR_INVALID_ARG_TYPE`
- [x] 2.8 类型棘轮基线 121 → **117**（这四条 TS2554 是真修掉的，不是被豁免）

## 3. KI-19 · 独立进程没注册公共 IPC（`ac56399`）

- [x] 3.1 核实 `initPublicIpc()` 仅在 `OPEN_SETTING_WINDOW` 里调用
- [x] 3.2 逐页核实受影响面：cookieAssistant 2 个通道、browserAssistant 5 个、
      llmConfig 2 个（messageBox / resumeEditor / readNoReplyReminderLlmMock 不依赖）
- [x] 3.3 新增 `features/standalone-bootstrap.ts`，引导收在一处并跟随
      `UI_ASSISTANT_MODES`（design D3）
- [x] 3.4 `main/index.ts` 改调它，`window-all-closed` 一并移入
- [x] 3.5 `initPublicIpc()` 加进程内幂等保护 + `__resetPublicIpcForTest()`
- [x] 3.6 既有 `initPublicIpc.test.ts` 的 beforeEach 补 reset（否则只有首例能注册）
- [x] 3.7 `standalone-bootstrap.test.ts` 14 例，核心是三个助手各自依赖的通道
      是否真的注册上；已验证去掉 `initPublicIpc()` 调用后 3 例转红

## 4. KI-20 · 独立模式保存后不关窗（`ac56399`）

- [x] 4.1 核实关窗在非独立路径由调用方的一次性监听负责，独立路径无人负责
- [x] 4.2 cookieAssistant / browserAssistant 的 saved 监听在独立模式下自行关窗
- [x] 4.3 `browserAssistant/window.ts` 把 `standalone` 传进 ipc 注册
- [x] 4.4 两条路径各一例（独立模式关窗 / 非独立模式不关窗），共 4 例

## 5. 失败可见性（`ac56399`，design D5）

- [x] 5.1 `handleSubmit` 补 catch + `ElMessage.error`
- [x] 5.2 失败时**不**广播 `cookie-saved`
- [x] 5.3 表单校验失败不纳入该 catch（el-form 自己提示，拦下反而吞掉）
- [x] 5.4 补 1 例：写入失败时提示错误、不广播、不报成功

## 6. 台账与文档

- [x] 6.1 KNOWN-ISSUES 记入 KI-17 / KI-18 / KI-19 / KI-20，均标 FIXED
- [x] 6.2 评审文档补 §八.6：**一次人工走查的信息量超过了整轮静态评审**，
      并据此建议把「开发态手动跑通一遍主流程」列入验收门槛

## 7. 验收

- [x] 7.1 `pnpm verify:modules` 通过
- [x] 7.2 `pnpm verify:worker-clean` 通过
- [x] 7.3 类型棘轮 117/117，语法错误 0
- [x] 7.4 单测 1071 passed
      —— 另有 10 例失败，**全部**是碰数据库的用例
      （`daemon/src/data/*`、`sqlite-plugin-integration`、`mcp-server/tool-contract`），
      报 `NODE_MODULE_VERSION 140 vs 115`：本机 better-sqlite3 当前是 Electron ABI
      （开发态应用正在运行），`prebuild-install` 取不到 Node ABI 预编译产物。
      与本变更无关——同一套用例在切回 Node ABI 时为全绿
- [x] 7.5 **用户在开发态实跑确认整条路径走通**：拉起助手 → 启动浏览器 → 登录 →
      回填 Cookie → 点确定保存。这是本变更唯一真正的验收，四条缺陷都是这么发现的
- [x] 7.6 `openspec validate fix-standalone-assistant-wiring --strict` 通过

> **未做，且说明原因**：E2E 未重跑。它跑的是打包产物，而四条缺陷里有三条
> 打包模式本就正确（见 proposal「不做的事」），重跑不构成对本变更的验证；
> 且需先 `build:unpack`，而当前 better-sqlite3 的 ABI 状态为开发态所用。
> 新增的 19 例单测覆盖了全部四条的回归面，并逐条验证过「改回去会红」。
