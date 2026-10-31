## Context

见 `proposal.md`。当前共享配置有三条读取路径：

- worker 主流程 `geek-auto-start-chat-with-boss/index.mjs`：启动时读一次，按 `fieldsForUseCommonConfig` 在 `boss.json` / `target-company-list.json` 与 `common-job-condition-config.json` 之间切换；
- 催单主流程 `ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts`：同样的开关判断，用于职位类型正则与屏蔽公司正则；
- 界面：主配置页每个字段组渲染复选框、只读回显和两个按钮；催单配置页与筛选条件查看器也读取该开关。

`runtime-file-utils.mjs` 在模块加载期已有一次「共享文件缺失时生成它」的迁移，是配置目录唯一会主动写文件的副作用点。

## Goals / Non-Goals

**Goals:**

- 让自动开聊与催单只存在一套筛选值来源：`boss.json` + `target-company-list.json`。
- 升级时保留「原本通过共享配置生效」的筛选行为：把已勾选字段组的共享值搬到私有配置。
- 迁移可重入、失败不破坏私有配置。
- 删除共享配置的全部 UI/IPC/窗口/路由/模板入口，而不是仅隐藏。

**Non-Goals:**

- 不迁移历史记录/筛选条件快照中的旧开关字段；旧快照按原样展示。
- 不删除用户磁盘上已有的 `common-job-condition-config.json`（保留为备份）。
- 不引入新的通用配置合并框架；迁移只服务本次退役。

## Decisions

### D1 · 迁移放在 `runtime-file-utils.mjs` 模块加载期

选择这里而不是 UI 主进程或 daemon：

- worker 可能在没有 UI 的情况下启动，迁移必须先于 worker 读取配置；
- daemon 不 import `runtime-file-utils.mjs`，且配置端点只负责读写，不适合承担文件语义迁移；
- 该文件已经是配置目录的唯一副作用点，旧迁移也在这里，替换它比新增第二处迁移更容易审计。

迁移函数在模块顶层执行，仅当 `config/boss.json` 存在且含 `fieldsForUseCommonConfig` 时动作；全新安装不触发。

### D2 · 按字段组整体搬运，不做逐字段智能合并

`fieldsForUseCommonConfig` 是字段组开关，运行时一旦为真就整组使用共享值（例如 `salary` 同时决定计算方式、下限、上限）。迁移必须保持这个原子性：

| 开关 | 写入目标 |
|------|----------|
| `city` | `boss.json.expectCityList` |
| `salary` | `boss.json.expectSalaryCalculateWay / expectSalaryLow / expectSalaryHigh` |
| `jobDetail` | `boss.json.jobDetailRegExpMatchLogic / expectJobNameRegExpStr / expectJobTypeRegExpStr / expectJobDescRegExpStr` |
| `blockCompanyNameRegExpStr` | `boss.json.blockCompanyNameRegExpStr` |
| `expectCompanies` | `target-company-list.json`（整个字符串数组） |

不逐字段合并（例如「共享值非空才覆盖」）会改变原语义：用户勾选共享配置时，共享值为空也表示「该条件不筛选」，必须原样覆盖。未勾选的字段组完全不碰。

### D3 · 共享文件缺失/损坏时不猜测，只摘开关

若共享文件不存在或 `JSON.parse` 失败，迁移无法知道原生效值。此时：

- 不写 `boss.json` 业务字段、不写 `target-company-list.json`；
- 仍然删除 `fieldsForUseCommonConfig`（能力已不存在，保留开关没有意义）；
- 记录一条警告日志，不阻断进程启动。

备选方案「保留开关等待下次重试」会让已删除能力的配置长期悬挂，且用户无法在 UI 修复；共享文件仍在磁盘，可人工恢复。共享文件损坏时原运行时也会走 `readConfigFile` 的自愈路径（重置模板），本来就已丢失共享值，因此这里不构成新增数据损失。

### D4 · 先写公司名单，最后移除开关

写入顺序：`target-company-list.json` → `boss.json`（含删除 `fieldsForUseCommonConfig`）。开关是迁移完成的标记，最后移除；若中途崩溃，下次加载仍看到开关并重试。反向顺序会在崩溃后留下「开关已删、公司名单没写」的不可恢复状态。

`writeConfigFile(..., { isSync: true })` 同步写入，与旧迁移一致。

### D5 · 共享文件保留、模板与白名单移除

- 删除 `default-config-file/common-job-condition-config.json`，`configFileNameList` 与默认内容映射不再登记它；
- daemon 的 `ALLOWED_CONFIG_FILES` 移除它；
- 用户已有文件不退删。

理由：删除能力不等于删除用户数据；保留文件让升级后仍可人工核对/回滚。模板移除保证新用户不再看到这个文件，白名单移除保证没有新代码路径能读到它。

### D6 · UI 删除而非禁用

主配置页 5 组字段恢复为始终可编辑：删除复选框、只读回显、`fillCommonConfigField`、`handleClickConfigCommonJobCondition`、`commonJobConditionConfig` ref 与事件监听。删除独立页面 `CommonJobConditionConfig`、路由、窗口创建、`waitForCommonJobConditionDone`、两个 IPC 与广播。不保留「隐藏入口」标志，因为能力已退役，隐藏只会留下死代码与误回归空间。

### D7 · 快照与查看器

`filter-condition-snapshot` 不再输出 `fieldsForUseCommonConfig`，`schemaVersion` 从 1 升到 2：快照是内容寻址的，形状变化就该有可辨认的版本号。旧快照仍按原内容展示，不做回填；`FilterConditionViewer` 删除「共用字段来源」分组。

### D8 · 测试策略

单测覆盖迁移的判定与写入语义，而不是只测「函数被调用」：

- 全部字段组、部分字段组、无开关/全假；
- 共享文件缺失、损坏；
- 重复 import 幂等；
- 公司名单写 `target-company-list.json` 而不是 `boss.json`；
- 写入顺序：模拟第二步写 `boss.json` 失败后，开关仍在、下次加载能重试（通过注入写文件失败或直接断言中间态）；
- 运行时读取：迁移后 worker/催单读取到合并值，且不再触碰共享文件（以读取调用断言或删除共享文件后仍工作验证）。

UI 侧删除对应测试与 E2E，新增断言：配置页不再出现「公共职位筛选条件」「填入公共职位筛选条件」等文案，字段仍可编辑并保存。

## Risks / Trade-offs

- **迁移覆盖掉用户后来改过的私有值** → 这是原语义的忠实还原：勾选共享配置时私有值本就不生效。未勾选的字段组不受影响。
- **共享文件损坏导致无法还原共享值** → 不写任何私有字段，保留共享文件并记录日志；用户可人工恢复。
- **旧版本回滚** → 合并后的值是普通 `boss.json` / `target-company-list.json` 字段，旧版本没有开关时会直接读取它们；共享文件也仍在，回滚到旧版本仍可用。
- **迁移在模块加载期执行，测试需要隔离 HOME** → 沿用现有 `runtime-file-utils.test.mjs` 的动态 import + 临时 HOME 模式。
- **字段组映射写错会静默改变筛选条件** → 用逐字段断言的单测锁定映射，并对字段组做覆盖；迁移代码只允许从共享对象取值，不允许读取 `boss.json` 同名字段，避免自引用。

## Migration Plan

1. 发布后首次 import `runtime-file-utils.mjs`（UI 启动或 worker 启动）时自动执行迁移。
2. 升级前建议用户关闭正在运行的任务；迁移同步写入，耗时在毫秒级。
3. 回滚：旧版本仍可读取合并后的私有配置；共享文件未被删除。
4. 迁移完成标志：`boss.json` 不再含 `fieldsForUseCommonConfig`。无数据库 schema 变更。
