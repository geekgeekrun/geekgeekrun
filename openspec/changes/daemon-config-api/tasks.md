## Preconditions

- [x] daemon HTTP/WS 栈已就位（P1 归档）
- [x] daemon 已有 ConfigService 雏形（运行时 ConfigController 已验证 Nest 栈可用）
- [x] UI 侧 readConfigFile/writeConfigFile 通过 IPC handler 读写（initPublicIpc.ts）
- [ ] 确认 daemon 能在 runtime/config/ 目录下读写（可能需要把这个路径告诉 ConfigService）

## Tasks

### 1. ConfigService — 核心读写逻辑

- [ ] 1.1 `packages/daemon/src/config/config.service.ts`
  - 白名单 ALLOWED_CONFIG_FILES = ['boss.json', 'llm.json', 'common-job-condition-config.json', 'resumes.json', 'schedules.json']
  - `get(name)` → 校验白名单 + 路径分隔符 + 读文件 + JSON.parse + { data, mtime }
  - 文件不存在 → { data: null, mtime: 0 }
  - JSON 解析失败 → throw new Error('INVALID_JSON')（Controller 转 400）
  - `set(name, data)` → 白名单 + 路径校验 → JSON.stringify → writeFile tmp → rename → { mtime }
  - `list()` → 返回白名单内文件的 { name, mtime, exists }

- [ ] 1.2 `packages/daemon/src/config/config.service.test.ts`
  - fake timers + tmpdir
  - 用例：正常读写 / 白名单外拒绝 / 路径穿越拒绝 / 文件不存在返回 null / JSON 非法抛错 / 原子写入（rename 顺序验证）

### 2. ConfigController — REST 端点

- [ ] 2.1 `packages/daemon/src/config/config.controller.ts`
  - `@Controller('api/config')`
  - `@Get()` list — GET /api/config → 全部白名单文件的 { name, mtime, exists }
  - `@Get(':name')` get — GET /api/config/:name → { data, mtime }
  - `@Put(':name')` set — PUT /api/config/:name body `{ data }` → { mtime }
  - 复用 daemon 现有 AuthGuard（bearer token + Origin 校验）

- [ ] 2.2 `app.module.ts` 注册 ConfigController

- [ ] 2.3 写操作后广播 WS 事件
  - inject EventHub 或等价 broadcaster
  - `config.updated:{ name, mtime }`

### 3. UI 侧 IPC handler 改 HTTP

- [ ] 3.1 `initPublicIpc.ts` —— `read-storage-file` / `write-storage-file` handler 底层实现
  - 原来：`const data = await readConfigFile(fileName)`
  - 改成：`const { data } = await fetchDaemon('config/' + fileName)`
  - 错误转 IPC error 通道返回

- [ ] 3.2 preload 里注入 `daemon.config` API（可选，渲染层直接用）
  - `daemon.config.read(name)` / `daemon.config.write(name, data)`

### 4. 验证

- [ ] 4.1 三包 tsc 零错误
- [ ] 4.2 ConfigService 单测 + ConfigController e2e
- [ ] 4.3 全量 vitest run 通过
- [ ] 4.4 手动 smoke：UI 保存配置 → daemon 日志看到 HTTP PUT → 读回来一致
- [ ] 4.5 OpenSpec validate daemon-config-api --strict
- [ ] 4.6 git commit

## Acceptance

- daemon 是唯一 runtime/config/*.json 写入方
- 任何进程不能绕过 daemon 直接写 JSON（UI IPC handler 底层走 HTTP）
- 写入原子性由 daemon 的 writeFile-tmp → rename 保证
- ConfigController 端点被 daemon 完整鉴权
- UI 侧行为不变——保存/加载配置和之前一样工作
