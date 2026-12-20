# unit-testing Specification

## Purpose
以 Vitest 覆盖除「BOSS 依赖主脚本」与「Electron 窗口/引导装配」之外的全部源码，并用覆盖率门槛把这条线钉住。它同时约束测试的隔离边界：不出网、不碰真实站点、不读写用户真实运行时目录。

## Requirements

### Requirement: Vitest 单元测试框架与 monorepo workspace

项目 SHALL 使用 **Vitest** 作为唯一单元测试框架，并在仓库根建立 Vitest workspace，按运行环境划分 project：`node` 环境用于非 UI 包及 UI 的 main/preload/common 纯逻辑；`happy-dom`（或等价 DOM 环境）用于 renderer 的 Vue 组件与 Pinia store。根 `package.json` MUST 提供 `test:unit` 与 `test:coverage` 脚本，覆盖率 provider 使用 `v8`。测试运行 MUST 不依赖网络、不访问真实 BOSS 直聘、不读写用户真实 `~/.geekgeekrun` 目录。

#### Scenario: 运行单元测试套件

- **WHEN** 执行 `pnpm test:unit`
- **THEN** Vitest 按 workspace 配置在对应环境下运行全部 `*.test.ts` / `*.spec.ts`
- **AND** 全程无网络请求、无真实浏览器、无对用户主目录的写入

#### Scenario: Vue 与 Node 代码在各自环境运行

- **WHEN** 被测文件为 renderer Vue 组件 / store
- **THEN** 该用例在 `happy-dom` 环境、经 `@vue/test-utils` 挂载运行
- **AND** 非 UI 包与 main/preload 纯逻辑在 `node` 环境运行

### Requirement: 被测范围与排除规则

单元测试 SHALL 覆盖所有非排除的 JS/TS/Vue 源文件。以下**完全依赖 BOSS 直聘、无法脱离真实站点**的主脚本 MUST 排除在测试与覆盖率统计之外：`packages/geek-auto-start-chat-with-boss/index.mjs`、`packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/**`、`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/**`。其余不可脱离 Electron/浏览器运行时且无纯逻辑可抽取的引导/入口文件（如 Electron 主入口、纯 Electron API 装配的窗口引导）MAY 计入 coverage 排除，但每个排除项 MUST 在配置中可见并有据可依。空包（`boss-auto-browse-and-chat`、`run-core-of-boss-auto-browse`，仅含 `node_modules`）不在范围内。

#### Scenario: BOSS 主脚本被排除

- **WHEN** 统计覆盖率
- **THEN** 三个 BOSS 依赖主脚本路径不计入分母、也不要求为其编写单测

#### Scenario: 非排除文件纳入覆盖

- **WHEN** 新增或修改一个非排除的源文件
- **THEN** 该文件纳入覆盖率统计，需有对应单测覆盖其可测逻辑

### Requirement: 全局覆盖率门槛

单元测试 SHALL 配置全局行覆盖率门槛 **≥80%**（对排除清单之外的范围）。`pnpm test:coverage` MUST 在低于门槛时以非零退出码失败，使其可用于 CI/提交 gate。

#### Scenario: 覆盖率达标通过

- **WHEN** 排除清单之外的整体行覆盖率 ≥80%
- **THEN** `pnpm test:coverage` 退出码为 0

#### Scenario: 覆盖率不足失败

- **WHEN** 整体行覆盖率 <80%
- **THEN** `pnpm test:coverage` 以非零退出码失败并报告未达标文件

### Requirement: 外部依赖的 mock 与隔离约定

针对副作用型依赖，单元测试 SHALL 采用隔离手段而非真实资源：文件系统与运行时目录用临时目录或 `vi.mock` 替身；网络（LLM 请求 `openai`、钉钉 webhook、GitHub Releases 轮询）MUST 被 mock，不发真实请求；数据库（`sqlite-plugin`）用内存或临时文件 SQLite 实例、测试后清理；Electron API 在 main/preload 单测中以替身注入。

#### Scenario: 网络调用被拦截

- **WHEN** 被测逻辑触发 LLM / 钉钉 / 更新检查等网络调用
- **THEN** 相应客户端被 mock，断言基于替身返回，无真实出网

#### Scenario: 数据库测试使用隔离实例

- **WHEN** 测试 `sqlite-plugin` 的持久化/变更日志逻辑
- **THEN** 使用内存或临时文件 SQLite 数据源，用例间互不污染，结束后清理

### Requirement: 原生模块 ABI 前置步骤的幂等与离线可用

单元测试依赖的原生模块（非 N-API，Electron 与 Node 需要各自 ABI 的二进制）在运行测试前 SHALL 被切换到 Node ABI。该前置步骤 MUST 先**探测当前状态**再决定是否动手：当该模块在当前 Node 运行时下已可正常加载时，SHALL 直接跳过，MUST NOT 发起任何网络请求。

这条与本 capability 既有的「测试运行 MUST 不依赖网络」互为表里：无条件重新下载会让离线环境下的测试必然失败，即使二进制本来就是对的。

该步骤 MUST NOT 依赖工具的可执行文件在 `PATH` 或某个 `node_modules/.bin` 下的解析结果——那类解析可能命中陈旧或损坏的副本，产生与真实原因无关的报错。它 SHALL 以明确的方式定位所需工具的真实入口。

当确需重建而重建失败时，系统 MUST 给出**可执行的**错误信息：至少说明当前 ABI 与期望 ABI 的差异，以及可行的补救方向；MUST NOT 只抛出底层模块解析栈。

#### Scenario: ABI 已正确时不触网

- **WHEN** 原生模块在当前 Node 运行时下已可加载，此时执行单元测试
- **THEN** 前置步骤 SHALL 跳过重建并立即返回
- **AND** 全程 MUST NOT 发起网络请求，离线环境下同样可跑通

#### Scenario: ABI 不匹配时才重建

- **WHEN** 原生模块因 ABI 不匹配而无法在当前 Node 下加载
- **THEN** 前置步骤 SHALL 执行重建

#### Scenario: 重建失败时的错误信息可据以行动

- **WHEN** 重建过程失败（如网络不可用）
- **THEN** 系统 SHALL 报出当前 ABI 与期望 ABI 及补救方向，MUST NOT 仅抛出底层模块解析栈

### Requirement: 验收门槛由机器在 push / PR 上执行

项目声明的验收门槛 SHALL 由持续集成在每次 push（非 tag）与 pull request 上自动执行，
MUST NOT 仅以文档形式存在而依赖人工记得运行。

流水线 SHALL 至少包含：内部模块引用的静态可解析性校验、worker 传递依赖的 Electron
洁净度校验、类型检查、单元测试、以及**界面包的真实构建**。其顺序 SHALL 遵循
「代价低的在前」，使常见错误更快得到反馈；构建 SHALL 位于末位，作为语法与模块解析
类问题的终审。

类型检查 SHALL 以棘轮方式纳入：**语法错误（TS1xxx）零容忍**，历史遗留的类型错误
允许存在但其总数 MUST NOT 增加。语法错误 SHALL 与类型错误**分开计数**——当文件
无法解析时编译器会抑制语义检查，致使错误总数不升反降，仅比较总数的判定会放行
这类最严重的缺陷。

#### Scenario: 语法错误被拦下

- **WHEN** 任一被类型检查覆盖的源文件存在语法错误（文件无法解析）
- **THEN** 流水线 SHALL 失败，且 MUST NOT 因错误总数未超过基线而放行

#### Scenario: 历史类型欠账不阻塞，但不许增加

- **WHEN** 类型错误数不高于记录的基线
- **THEN** 该步骤 SHALL 通过
- **AND** 当错误数超过基线时 SHALL 失败，并提示修复新增项或显式更新基线

#### Scenario: 界面包必须真的构建得出来

- **WHEN** 界面包的构建失败
- **THEN** 流水线 SHALL 失败——单元测试全绿 MUST NOT 被当作构建可用的证据

### Requirement: 内部模块引用的静态可解析性校验

项目 SHALL 提供一个可在流水线中执行的校验，确认**全部内部模块引用**
（相对路径引用与 workspace 内部包 `@geekgeekrun/*` 的引用）都能解析到实际存在的文件。
删除或移动文件时「有没有消费方」的判断 MUST NOT 依赖人工检索。

该校验 SHALL 按**打包器与 TypeScript 的解析规则**进行，而非 Node ESM 的严格规则：
需支持扩展名补全、TypeScript ESM 中 `.js` 说明符指向 `.ts` 源文件的写法、
目录 `index.*`，以及构建产物目录尚未生成时回退到源码目录。

校验范围 SHALL NOT 覆盖外部 npm 包与构建工具别名——前者属包管理器职责，
后者的解析规则不在该校验掌握之内，纳入只会产生误报。

#### Scenario: 引用了不存在的文件时失败

- **WHEN** 某处引用的内部模块在磁盘上不存在（例如其文件已被删除）
- **THEN** 校验 SHALL 以非零退出码失败，并指出引用方文件与被引用的说明符

#### Scenario: TypeScript 的 `.js` 说明符不被误报

- **WHEN** 源码以 `./foo.js` 形式引用实际为 `./foo.ts` 的文件
- **THEN** 校验 SHALL 判定其可解析，MUST NOT 报错

#### Scenario: 外部依赖不在校验范围内

- **WHEN** 源码引用外部 npm 包
- **THEN** 校验 SHALL 跳过它，不因其解析细节产生误报

### Requirement: 覆盖率针对源码统计

覆盖率 SHALL 针对**源码**统计。测试 MUST NOT 经包名解析到同一工作区内其它包的
**构建产物**——需要时 SHALL 通过测试运行器的路径别名指向源码。

这条约束有两个理由，第二个更重要：

1. 经包名与经源码路径导入同一份代码会产生**两个模块实例**，源码侧的覆盖被稀释，
   报表因此失真——一个被集成测试充分驱动的文件可能显示为个位数覆盖率。
2. 单元测试命令**不重建**依赖包，因此经包名导入时测到的是**上一次构建的产物**。
   改完源码直接跑测试，绿灯并不能说明新代码是对的。

#### Scenario: 测试解析到源码而非构建产物

- **WHEN** 测试导入同一工作区内另一个包
- **THEN** 该导入 SHALL 解析到该包的源码

#### Scenario: 覆盖率反映源码的真实执行情况

- **WHEN** 某源文件被集成测试实际驱动
- **THEN** 覆盖率报表 SHALL 体现该执行，MUST NOT 因模块实例分裂而显示为未覆盖

### Requirement: 覆盖率排除项须逐项说明理由，且随代码移动而迁移

`coverage.exclude` 的每一项 SHALL 附带其被排除的理由。排除的判据 SHALL 是
「该文件是否含有独立于宿主环境（Electron 窗口 / 浏览器 / 真实站点）的可测逻辑」，
MUST NOT 以「不好测」或「为了让门槛通过」为由排除。

当被排除的代码**移动到新路径**时，排除项 SHALL 一并迁移。否则同一批代码会在旧路径
上仍被排除、在新路径上以零覆盖进入分母——表现为覆盖率无故下跌，而原因与代码质量无关。

#### Scenario: 排除项写明理由

- **WHEN** 向排除清单新增一项
- **THEN** 该项 SHALL 附带说明其为何没有可独立测试的逻辑，以及改由哪一层验证

#### Scenario: 代码移动后排除项同步迁移

- **WHEN** 已被排除的文件被移动或拆分到新路径
- **THEN** 排除项 SHALL 更新到新路径
- **AND** 若拆分后产生了含可测逻辑的新文件，这些文件 MUST NOT 被一并排除
