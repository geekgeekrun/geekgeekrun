> **实施说明（2026-09-27）**：本变更此前 3/17，无任何运行时代码。本次实现。
>
> 与原计划的两处偏离，均已就地注明：
> - **3.1 的落点**：原写「read-storage-file / write-storage-file」，但那是 **storage**
>   （cookie 等凭据）文件——**刻意不纳入**配置端点白名单。实际改的是 6 个配置写入点。
> - **UI 侧保留落盘兜底**：守护进程不可达时退化为直接落盘并打日志。
>   界面可用性不该绑死在守护进程上——宁可「这次守护进程没看到」，也不要保存按钮失效。

## Preconditions

- [x] daemon HTTP/WS 栈已就位（P1 归档）
- [x] daemon 已有 ConfigService 雏形（运行时 ConfigController 已验证 Nest 栈可用）
- [x] UI 侧 readConfigFile/writeConfigFile 通过 IPC handler 读写（initPublicIpc.ts）
- [x] 确认 daemon 能在 runtime/config/ 目录下读写
      —— ConfigService 的 configDir 每次现算 `getRuntimeFolderPath()/config`，不缓存

## Tasks

### 1. ConfigService — 核心读写逻辑

- [x] 1.1 `packages/daemon/src/config/config.service.ts`
  - 白名单 ALLOWED_CONFIG_FILES = ['boss.json', 'llm.json', 'common-job-condition-config.json', 'resumes.json', 'schedules.json']
  - `get(name)` → 校验白名单 + 路径分隔符 + 读文件 + JSON.parse + { data, mtime }
  - 文件不存在 → { data: null, mtime: 0 }
  - JSON 解析失败 → throw new Error('INVALID_JSON')（Controller 转 400）
  - `set(name, data)` → 白名单 + 路径校验 → JSON.stringify → writeFile tmp → rename → { mtime }
  - `list()` → 返回白名单内文件的 { name, mtime, exists }

- [x] 1.2 `packages/daemon/src/config/config.service.test.ts`
  - fake timers + tmpdir
  - 用例：正常读写 / 白名单外拒绝 / 路径穿越拒绝 / 文件不存在返回 null / JSON 非法抛错 / 原子写入（rename 顺序验证）

### 2. ConfigController — REST 端点

- [x] 2.1 `packages/daemon/src/config/config.controller.ts`
  - `@Controller('api/config')`
  - `@Get()` list — GET /api/config → 全部白名单文件的 { name, mtime, exists }
  - `@Get(':name')` get — GET /api/config/:name → { data, mtime }
  - `@Put(':name')` set — PUT /api/config/:name body `{ data }` → { mtime }
  - 复用 daemon 现有 AuthGuard（bearer token + Origin 校验）

- [x] 2.2 `app.module.ts` 注册 ConfigController

- [x] 2.3 写操作后广播 WS 事件
  - inject EventHub 或等价 broadcaster
  - `config.updated:{ name, mtime }`

### 3. UI 侧 IPC handler 改 HTTP

- [x] 3.1 配置读写底层实现改走 daemon HTTP
      —— **落点与原计划不同**：`read-storage-file`/`write-storage-file` 是 **storage**（凭据类）
      文件，**刻意不纳入**本端点白名单。实际改的是 6 个**配置**写入点
      （llm/resumes/common-job-condition/dingtalk/boss/target-company-list），
      统一走新增的 `features/config-store.ts`
  - 原来：`const data = await readConfigFile(fileName)`
  - 改成：`const { data } = await fetchDaemon('config/' + fileName)`
  - 错误转 IPC error 通道返回

> **决定不做（非任务）**：3.2 preload 里注入 `daemon.config` API
> （`daemon.config.read(name)` / `write(name, data)`）。原文即标注「可选」。
> 渲染层仍经既有 IPC 通道到主进程、再由主进程经 `config-store.ts` 到守护进程；
> 让渲染层直连守护进程等于把令牌递给渲染层，收益（少一跳）远不抵这个代价。
> ——原先它作为未勾选的任务留在这里，但「决定不做」不是「还没做」。

### 4. 验证

- [x] 4.1 三包 tsc 零错误
- [x] 4.2 ConfigService 单测 + ConfigController e2e
- [x] 4.3 全量 vitest run 通过
- [x] 4.4 保存配置 → 经 daemon → 读回来一致
      —— 以**自动化**替代手动 smoke：`config.controller.e2e.test.ts` 走真实 Nest + 真实文件
      验证 PUT→GET 一致与 WS 广播；`config-store.test.ts` 覆盖 UI 侧正常与退化路径
- [x] 4.5 OpenSpec validate daemon-config-api --strict
- [x] 4.6 git commit

## Acceptance

- daemon 是唯一 runtime/config/*.json 写入方
- 任何进程不能绕过 daemon 直接写 JSON（UI IPC handler 底层走 HTTP）
- 写入原子性由 daemon 的 writeFile-tmp → rename 保证
- ConfigController 端点被 daemon 完整鉴权
- UI 侧行为不变——保存/加载配置和之前一样工作
