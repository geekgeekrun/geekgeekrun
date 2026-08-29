# @geekgeekrun/protocol

跨进程共享的协议定义。CLI 脚本、Electron 主进程、渲染层、守护进程都从这里取
同一份事实来源。

## 三条硬约束

1. **无构建步骤**：运行时入口是 `.mjs`，类型是手写的 `.d.mts`。消费方里有纯
   `.mjs` 的 CLI，一旦引入编译，`pnpm start` 就多一个前置步骤。
2. **零运行时依赖**：`package.json` 里没有 `dependencies`，将来也不应该有。
3. **不依赖 Electron / 数据库 / 浏览器引擎 / 任何原生模块**：它承载的是定义
   而非行为，任何进程在任何运行时下都应当能加载它。

不满足这三条的东西，都不属于协议包。

## 内容

| 文件 | 作用 |
|---|---|
| `exit-reasons.mjs` | 退出原因注册表与两个互不推导的判定 |
| `events.mjs` | 守护进程消息类型常量 |
| `types.d.mts` | 消息载荷的 DTO 类型 |

## 「有意退出」与「该不该重启」是两个问题

这是本包最容易被误解的一处。两条守护实现问的根本不是同一件事：

- **CLI 守护**（`daemon-main.mjs`）问「子进程是**有意**退出，还是崩了？」
  有意则透传退出码给上层，崩了才重启 → 用 `isKnownLegacyExitCode(n)`。
- **UI 守护**（`pm/daemon.js`）问「这个原因**该不该**重启？」
  → 用 `isRestartable(code)`。

因此 `COOKIE_INVALID` / `ERR_INTERNET_DISCONNECTED` / `ACCESS_IS_DENIED` 在
CLI 下不重启、在 UI 下会被重启——这不是 bug，两边各自成立。

`isRestartable()` 对**未登记的 code 返回 `true`**：新的失败原因在未及登记时
应当倾向于恢复运行，而不是静默地终止任务。

## 类型解析的现状

`@electron-toolkit/tsconfig` 给的是 `moduleResolution: "node"`（node10）加
`noImplicitAny: false`。在这套配置下，从 `.mjs` 导入的类型有可能解析不到而退化
为 `any`——现有的 `@geekgeekrun/utils/sleep.mjs` 就是这个状态（它没有 `.d.ts`）。

**本包的 `.d.mts` 实测可以被解析到**：TypeScript 会把 `xxx.mjs` 的导入映射到
同名的 `xxx.d.mts`，这条扩展名替换规则在 node10 解析下同样生效。已用类型探针
验证 `getNoAutoRestartLegacyExitCodes()` 得到的是 `number[]` 而非 `any`。

因此新增 `.mjs` 时请一并写 `.d.mts`，不要写 `.d.ts`——后者配 `.mjs` 不成立。

运行时正确性仍由 `exit-reasons.test.mjs` 与各消费方自己的单测保证，类型只是
额外的一层。

**不要**为了让类型解析成功去改 `@electron-toolkit/tsconfig` 基座的
`moduleResolution`——那会波及整个 UI 包的编译语义，代价远大于收益。
