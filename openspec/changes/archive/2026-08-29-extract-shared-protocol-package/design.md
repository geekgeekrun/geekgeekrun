## Context

动机见 `proposal.md - Why`；本变更是 `docs/geekgeekrund-refactor-blueprint.md` 的 P0。

设计上要迁就的现状约束（均已在源码核对）：

| 约束 | 事实 | 影响 |
|---|---|---|
| 消费方运行时不统一 | CLI 是纯 Node 跑 `.mjs`；UI 主进程是 Electron 跑 electron-vite 打包产物；渲染层是 Vite 打包的浏览器代码；P1 的 daemon 还没有 | 包必须**无构建步骤**且不依赖任何环境能力 |
| `moduleResolution: "node"` | `@electron-toolkit/tsconfig` 基座给的是 node10 解析，且 `noImplicitAny: false` | 现有 `@geekgeekrun/utils/sleep.mjs` 的导入类型实际是 `any`——能编译只是因为关了 `noImplicitAny`。新包的类型解析同样不能想当然 |
| `isolatedModules: true` | 同上基座 | 普通数字 `enum` 可用（仅 `const enum` 受限），但计算成员的类型行为需实测 |
| main 进程默认 externalize | `electron.vite.config.ts` 的 `externalizeDepsPlugin` 只对 `@geekgeekrun/utils` 等三项 `exclude`（即打进 bundle），其余依赖走 external | 无构建的源码包若被 external，打包产物需在 `node_modules` 里找到它——与 `utils` 同类，应同样列入 `exclude` |
| CLI 与 UI 的重启规则本就不同 | CLI：已知码 ⇒ 透传不重启；UI：`noAutoRestartExitCodeSet` ⇒ 不重启。`81/83/84` 两边结论相反 | 注册表不能用**一个** `restartable` 字段同时表达两边 |
| 两套现成单测 | `enums.test.mjs`（含「恰好 6 个名」结构断言）、`auto-start-chat.test.ts`、`run-common.test.ts` | 它们是本变更的回归门；除结构断言外应当一字不改地继续通过 |

## Goals / Non-Goals

**Goals:**
- 退出原因只有一处定义，两条链路的规则都能从它如实推出，且**推出的结果与今天逐条相同**。
- 包能被四类消费方直接加载，不引入构建步骤、不引入新的运行时依赖。
- 「零行为变更」是可验证的，而不是声称的——以现有单测不改动即通过作为主要证据。

**Non-Goals:**
- 不设计 WebSocket / HTTP 协议本身（P1）。
- 不改任何退出路径的调用点（`process.exit(...)` 落点、`app.exit(...)`、错误消息匹配全部原样）。
- 不为「退出原因上报」建立传输通道（P3）。
- 不追求 UI 侧 `AUTO_CHAT_ERROR_EXIT_CODE` 的类型精度提升——保持可用即可，类型收紧不是本变更的目标。

## Decisions

### D1：包形态用「`.mjs` 源码 + 手写 `.d.ts`」，不用 TypeScript 构建

选它是因为消费方里有纯 `.mjs` 的 CLI：一旦引入 `tsc` 构建，`pnpm start` 就多一个前置编译步骤，而这个包的价值恰恰在于「谁都能直接读」。

**备选：像 `sqlite-plugin` 那样 TS + `tsc --outDir dist`。** 拒绝——该包的 `dist` 扁平布局已经足够脆（`tsconfig.json` 必须显式排除 `*.test.ts` 与 `test-helpers.ts`，否则布局被破坏，见 `CLAUDE.md`），再复制一份同样的脆弱性没有收益。协议包内容是常量与类型，TS 带来的收益也最小。

**备选：放进 `@geekgeekrun/utils`。** 拒绝——`utils` 依赖了 `openai`，而协议包必须保持零依赖、可被任何进程加载；混在一起会让 P1 的 daemon 为了读一张退出码表而拖进 LLM SDK。

### D2：UI 侧 `AUTO_CHAT_ERROR_EXIT_CODE` 改为「注册表派生的对象」，而非保留 `export enum`

`auto-start-chat.ts` 中该枚举改为由注册表在模块加载时构造出同构对象（名 → 码 + 码 → 名），并显式标注导出类型。

**备选：保留 `export enum`，成员写成计算初始化器（`COOKIE_INVALID = LEGACY.COOKIE_INVALID`）。** 形式上改动更小，但踩两个坑：一是数字枚举的计算成员要求初始化器类型为 `number`，而在 `moduleResolution: "node"` 下从 `.mjs` 导入的值很可能解析为 `any`（现有 `utils` 导入就是这样），能否通过 `tsc` 需要实测；二是即使通过，`enum` 的字面量类型也已退化，保留 `enum` 关键字只剩形式意义。

采用派生对象前**必须先确认的事实**（已核对）：全仓对 `AUTO_CHAT_ERROR_EXIT_CODE` 的引用（`RunningOverlay/index.vue`、两个 worker flow、`run-common.ts` 及各测试）**全部在值位置**，无一处把它当类型用。因此丢掉 `enum` 的类型语义不会波及调用方。

类型解析这件事本身按「尽力而为」处理：优先让 `.d.ts` 在 node10 解析下生效；若不生效则退回 `any`（与今天 `utils` 的现状一致，不构成回归），并由单测保证运行时正确。**MUST NOT** 为了让类型解析成功而去改 `@electron-toolkit/tsconfig` 基座的 `moduleResolution`——那会波及整个 UI 包的编译语义，代价远大于收益。

### D3：注册表分开表达「有意退出」与「该不该重启」

这是本变更的核心建模决定，也是唯一一处「设计」而非「搬运」。

今天 CLI 与 UI 对 `81/83/84` 的处置相反，不是 bug，是两个问题被同一个数据结构表达了：

- CLI 守护问的是「子进程是**有意**退出，还是崩了？」——有意则透传退出码给上层，崩了才重启；
- UI 守护问的是「这个原因**该不该**重启？」

所以注册表提供两个互不推导的判定：**「码是否已登记」**回答前者，**`restartable` 字段**回答后者。`restartable` 的取值以 UI 语义为准（它正是 P3 要继承的那一套）：`COOKIE_INVALID` / `ERR_INTERNET_DISCONNECTED` / `ACCESS_IS_DENIED` 为 `true`，`NORMAL` / `LOGIN_STATUS_INVALID` / `PUPPETEER_IS_NOT_EXECUTABLE` / `LLM_UNAVAILABLE` 为 `false`。

**备选：给注册表两组 `restartable`（CLI 一组、UI 一组）。** 拒绝——那是把「同一字段两种含义」换成「两个字段一个含义」，仍然掩盖了两条链路问的根本不是同一个问题。

**未登记即可重启**的默认规则只挂在第二个判定上：查不到的 code 判定为可重启。第一个判定对未登记的码一律返回否（照旧按未捕获的内部错误处理）。

### D4：`run-common.ts` 的 no-restart 列表改派生，是本变更「被真正消费」的证据

三个手写成员改为 `restartable === false && legacyExitCode !== 0` 的过滤结果，注入格式（逗号分隔字符串）与环境变量名不变，结果仍为 `{82, 85, 86}`。

这条不只是顺手清理：如果 P0 只是把两份枚举合成一份而没有任何一处逻辑改从注册表读，那么「唯一事实来源」就只是文件数量的变化。这条改动让**重启策略**真正落到注册表上，`run-common.test.ts` 也因此成为一条有意义的等价性回归。

### D5：CLI 枚举补齐 `LLM_UNAVAILABLE=86`，并承认这是一处语义收敛

收敛后 CLI 守护的「已知码」集合从 6 个变为 7 个。`main.mjs` 的退出点只有 `COOKIE_INVALID` / `LOGIN_STATUS_INVALID` / `ERR_INTERNET_DISCONNECTED` / `ACCESS_IS_DENIED`（已逐一核对），不产出 86，故**运行时行为不变**；但 `enums.test.mjs` 中「恰好 6 个名 / 数值集合恰为 {0,81..85}」的结构性断言会失败，需随本变更更新为 7。

**备选：让 CLI 继续导出 6 成员的过滤视图。** 拒绝——那等于把今天要消灭的分叉重新实现一遍，且需要额外解释「为什么 CLI 看不见 86」。

### D6：`events.mjs` / `types.d.ts` 只进包、不铺开

包内先收录当前已存在且稳定的守护消息 `type`（`ping` / `user-process-register` / `check-should-exit` / `start-worker` / `stop-worker` / `get-status` / `worker-to-gui-message` / `worker-screenshot` / `worker-exited` / `worker-disconnected`）与其载荷形状，**但不改写现有那 40 余处字符串字面量**。

理由：旧 JSONL 协议在 P1 与新通道并存、在 P8 删除。对一段注定要删的代码做全量替换，收益为零、冲突面却很大（`pm/daemon.js` 与 UI 多处会同时被 P1/P2 改动）。新常量的第一个消费方是 P1 的新 daemon 及其客户端。

### D7：新包的打包归属跟随 `@geekgeekrun/utils`

在 `electron.vite.config.ts` 的 `externalizeDepsPlugin({ exclude: [...] })` 中加入 `@geekgeekrun/protocol`，使它像 `utils` 一样被**打进 main 进程 bundle**，而不是留作 external 依赖去打包产物的 `node_modules` 里找。渲染层本就不 externalize，无需额外处理。

这条不做的话，`pnpm dev` 因走 symlink 一切正常，问题只会在 `build:unpack` 后的 E2E 或安装包里暴露——正是最难查的那类。

## Risks / Trade-offs

- **[UI 侧类型退化为 `any`]** → 与现有 `@geekgeekrun/utils` 导入的现状一致，不构成回归；运行时正确性由 `packages/protocol/exit-reasons.test.mjs` 与保持不改的 `auto-start-chat.test.ts` 双重保证。若 `.d.ts` 能被解析则是净收益，不能也不阻塞。
- **[渲染层被拖进新包]** → `RunningOverlay/index.vue` 经 `auto-start-chat.ts` 间接引用协议包，Vite 需要能处理 workspace symlink 下的 `.mjs`。风险低（`@geekgeekrun/utils/sleep.mjs` 已有同样的引用路径在渲染层跑通），但 `pnpm --filter geekgeekrun-ui build` 必须实跑一次确认。
- **[打包产物找不到新包]** → 由 D7 消除；验收方式是 `build:unpack` 后跑 E2E，而不是只看 `pnpm dev`。
- **[「零行为变更」变成一句口号]** → 验收口径：现有测试文件只允许因**过度约束**而修改，不允许因行为变化而修改。实施中命中两处：`enums.test.mjs` 的「恰好 6 个名」（对应 D5 有意的语义收敛），以及 `run-common.test.ts` 中以 `join(',')` 钉死注入顺序的那一条——注入值是集合、守护侧解析成 Set，顺序从不是契约，改为按集合比对后断言语义不变。**除此之外任何现有测试都不允许改**；一旦需要，说明抽取改变了行为，应先回到设计。
- **[包的边界被后续变更冲垮]** → P1 起会有往包里塞东西的压力（DTO、常量、工具函数）。约束写进 spec：无构建、零运行时依赖、不依赖 Electron/DB/浏览器引擎——凡是不满足这三条的，都不属于协议包。

## Migration Plan

单次落地，无灰度、无开关——纯抽取不存在「一半迁移」的中间态。

1. 新增 `packages/protocol` 并跑通其自身单测（此时无人消费，可独立验证）。
2. 两处枚举改派生 + `run-common.ts` 改派生，一次提交完成；此时全量 `pnpm test:unit` 必须绿（仅 `enums.test.mjs` 结构断言被更新）。
3. `pnpm --filter geekgeekrun-ui typecheck` + `build` + `build:unpack` + `pnpm test:e2e` 依次验收。

**回滚**：还原上述三个文件即可，新包留着不影响任何链路（无人引用时它是惰性的）。
