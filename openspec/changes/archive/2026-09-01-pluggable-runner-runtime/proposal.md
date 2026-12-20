## Why

任务进程今天只能跑在一个运行时上：Electron。原因不是任务需要 Electron 的能力，而是它**曾经**需要——三个 worker 入口 `import { app, dialog } from 'electron'` 只为弹窗与就地建窗。P5 已经把这些出口改成了「请求守护进程派生独立界面进程」，worker 因此变成一段纯 Node 脚本。

障碍拆掉之后，让用户指定运行时才成为一件小事，而它的收益是实在的：

- **启动开销**：Electron 二进制上百 MB，启动一个 worker 要拉起整套 Chromium 运行时，而 worker 根本不渲染任何东西。
- **可移植**：纯 Node/Bun/Deno 的 worker 可以在没有图形环境的机器上跑（服务器、容器、CI）。
- **可诊断**：Node 生态的调试与 profiling 工具链在 `ELECTRON_RUN_AS_NODE` 下常有掣肘。

本变更是 P6：允许用户指定 Runner 的运行时路径，**默认仍使用本程序自带的 Electron（`ELECTRON_RUN_AS_NODE`）**，由守护进程负责探测、校验与失败回退。

**Runner 运行时与 UI 运行时就此分离**——界面进程永远由 Electron 承载，Runner 想跑在什么上都行。

## What Changes

- **新增配置 `runtime.json`**：`{ kind: 'electron' | 'node' | 'bun' | 'deno' | 'custom', path?: string }`。缺省或缺失时等价于 `{ kind: 'electron' }`，即今天的行为。
- **守护进程负责探测与校验**：接受一个路径时先 spawn `--version` 之类的探测命令确认可执行、可识别；校验失败 SHALL 回退默认值并明确告知，MUST NOT 静默失败或让任务启动卡住。
- **派生任务时按配置选择可执行文件与参数形态**：Electron 走 `ELECTRON_RUN_AS_NODE=1` + 现有入口；Node/Bun/Deno 走各自的脚本入口。二者传给任务的**参数与环境变量语义保持一致**——任务不应知道自己跑在什么上。
- **新增 `/api/runtimes`**：列出已探测到的候选运行时及其可用性，供界面呈现与外部客户端查询。
- **准入条件是 P5 的静态断言**：「三个 worker 入口及其传递依赖不含 Electron 引用」必须为真，本变更才有意义。tasks 中列为第 0 步。
- **不做**：不改任务的业务逻辑与参数契约；不让界面进程可配置运行时（它永远是 Electron）；不做运行时的自动下载或版本管理——只接受用户给出的路径。

## Capabilities

### New Capabilities

- `runner-runtime`: 任务运行时的可插拔契约——支持的运行时种类、路径探测与校验、失败回退、以及「任务对自身运行时无感知」的等价性约束。

### Modified Capabilities

- `configuration`: 新增 `runtime.json` 配置文件——字段、缺省语义与自愈行为，纳入既有的运行时目录布局与模板初始化体系。
- `daemon-service`: 新增运行时查询端点——列出候选运行时及其可用性。

## Impact

- **新增**：`~/.geekgeekrun/config/runtime.json` 与其默认模板；`packages/daemon` 的运行时探测与解析模块；`/api/runtimes` 端点。
- **改动**：守护进程派生任务的那一处（可执行文件与参数由运行时解析结果决定）；界面新增一处运行时设置入口（可后置）。
- **前置**：**P5 是硬前置**——worker 仍含 Electron 依赖时，本变更无法生效（非 Electron 运行时会在加载期直接失败）。
- **风险**：中低。难点不在选运行时，而在**参数与环境变量在不同运行时下的等价性**——ESM 解析、`process.argv` 的偏移、原生模块的可用性在四种运行时下并不一致。design 逐条给出口径。
- **注意**：任务侧若仍依赖 `better-sqlite3`（P8 之前的写路径确实依赖），则可选运行时会被原生模块的 ABI 限制——这一点必须在实现时如实告知用户，而不是让它表现为「换了运行时就崩」。
