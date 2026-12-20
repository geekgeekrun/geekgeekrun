# @geekgeekrun/protocol

跨进程共享的协议定义。守护进程、Electron 主进程、渲染层、worker、MCP 都从这里取
同一份事实来源。

## 三条硬约束

1. **无构建步骤**：运行时入口是 `.mjs`，类型是手写的 `.d.mts`。
   （P1 时的理由是「消费方里有纯 `.mjs` 的 CLI，引入编译会给 `pnpm start` 多一个前置步骤」——
   CLI 包已随 P8 删除，`pnpm start` 现在本来就要先编译 daemon。但这条约束本身仍然成立，
   理由换成了下面第 3 条：**没有构建产物，就没有「哪个运行时能加载它」这个问题**。）
2. **零运行时依赖**：`package.json` 里没有 `dependencies`，将来也不应该有。
3. **不依赖 Electron / 数据库 / 浏览器引擎 / 任何原生模块**：它承载的是定义
   而非行为，任何进程在任何运行时下都应当能加载它。

不满足这三条的东西，都不属于协议包。

## 内容

| 文件 | 作用 |
|---|---|
| `exit-reasons.mjs` | 退出原因注册表 + `isRestartable()` + `resolveExitReason()`（P8 前这里还有一组数字退出码函数，见下节） |
| `events.mjs` | 守护进程消息类型常量 |
| `types.d.mts` | 消息载荷的 DTO 类型 |
| `ui-modes.mjs` | 独立 UI 模式枚举与判定（守护进程校验界面请求、UI 主进程路由 `--mode`，同取一份） |

## 「有意退出」与「该不该重启」曾是两个问题，现在只剩一个

P1–P7 期间有两条守护实现，问的不是同一件事：CLI 守护（`daemon-main.mjs`）问
「子进程是**有意**退出，还是崩了？」（`isKnownLegacyExitCode(n)`）；UI 守护
（`pm/daemon.js`）问「这个原因**该不该**重启？」（`isRestartable(code)`）。
于是同一个 `COOKIE_INVALID` 在 CLI 下不重启、在 UI 下会重启——两边各自成立，不是 bug。

**P8 删掉了 CLI 那一半**：`toLegacyExitCode` / `fromLegacyExitCode` /
`buildLegacyExitCode` / `getNoAutoRestartLegacyExitCodes` / `isKnownLegacyExitCode`
五个外部函数全部移除，只剩守护进程这一侧的 `isRestartable(code)`。
数字退出码仅作为**内部**反查表（`CODE_BY_LEGACY_EXIT_CODE`）存在，
供 `resolveExitReason` 的第 3 条兜底路径把未知数字码反查成字符串 code。

> 仍有一处未转过来：依赖下载还在用数字退出码 80（`KI-15`）。

`isRestartable()` 对**未登记的 code 返回 `true`**：新的失败原因在未及登记时
应当倾向于恢复运行，而不是静默地终止任务。

## 类型解析的现状

`@electron-toolkit/tsconfig` 给的是 `moduleResolution: "node"`（node10）加
`noImplicitAny: false`。在这套配置下，从 `.mjs` 导入的类型有可能解析不到而退化
为 `any`——现有的 `@geekgeekrun/utils/sleep.mjs` 就是这个状态（它没有 `.d.ts`）。

**本包的 `.d.mts` 实测可以被解析到**：TypeScript 会把 `xxx.mjs` 的导入映射到
同名的 `xxx.d.mts`，这条扩展名替换规则在 node10 解析下同样生效。已用类型探针
验证过（当时用的探针 `getNoAutoRestartLegacyExitCodes()` 已随 P8 删除）。

因此新增 `.mjs` 时请一并写 `.d.mts`，不要写 `.d.ts`——后者配 `.mjs` 不成立。

运行时正确性仍由 `exit-reasons.test.mjs` 与各消费方自己的单测保证，类型只是
额外的一层。

**不要**为了让类型解析成功去改 `@electron-toolkit/tsconfig` 基座的
`moduleResolution`——那会波及整个 UI 包的编译语义，代价远大于收益。
