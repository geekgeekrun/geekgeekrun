## 端点设计

### ConfigController（daemon）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/config/:name` | 读配置文件，返回 `{ name, data, mtime }` |
| PUT | `/api/config/:name` | 写配置文件，body `{ data }`，返回 `{ name, mtime }` |
| GET | `/api/config` | 列出所有配置文件名 + mtime |

`name` 参数是配置文件名（不带路径），如 `boss.json`、`llm.json`。daemon 内部解析到 `<runtime>/config/<name>`。

**白名单**：不是所有文件都能读写。允许列表硬编码在 ConfigService 里：
- `boss.json`（BOSS 登录 cookie / 账号）
- `llm.json`（LLM 配置 + API key）
- `common-job-condition-config.json`（岗位条件）
- `resumes.json`（简历列表）
- `schedules.json`（定时任务）

**安全**：和其他端点一样，走 bearer token + Origin 校验。

## ConfigService 核心逻辑

### 读（get）

```
get(name): Promise<{ data, mtime }>
  1. 校验 name 在白名单内 + 不含路径分隔符
  2. fs.readFile → JSON.parse → { data, mtime }
  3. 文件不存在 → { data: null, mtime: 0 }（允许首次写入）
  4. JSON 解析失败 → 抛 400（调用方写入了非法 JSON）
```

### 写（set）

```
set(name, data): Promise<{ mtime }>
  1. 白名单 + 路径校验同上
  2. 生成临时路径 <file>.tmp.new.<pid>
  3. JSON.stringify + fs.writeFile(tmpPath)
  4. fs.rename(tmpPath, actualPath) —— 原子替换
  5. 广播 WS 事件 config.updated:{ name, mtime }
  6. 返回 { mtime: Date.now() }
```

**原子写入**：writeFile 到 .tmp → rename 到目标。这是整个 change 最重要的一条——
之前 UI 直接 `fs.writeFileSync` 如果崩溃在中途会留下半截 JSON。daemon 作为唯一写入方后，
atomic rename 消除了这个窗口。

**不做文件级锁**——rename 本身就是原子的；并发写同一文件时，rename 顺序即最终值。
如果将来需要更强的一致性（比如 schedules.json 不能被 UI 和 scheduler 同时改），再加 per-file lock。

## WS 广播

写入成功后，daemon 往 EventHub 广播：
```typescript
{ type: 'config.updated', name: 'llm.json', mtime: 1725000000000 }
```

UI 渲染层（preload 注入）和 worker 都可以订阅这个事件来热刷新——但**本 change 不实现订阅端**，
只保证广播通路已通。订阅端改在后续 change（或各自模块自行订阅）。

## UI 侧改动边界

### 改什么

`initPublicIpc.ts` 里：
- `read-storage-file` handler：从 `readConfigFile(name)` → `fetch('/api/config/' + name, { headers: token })`
- `write-storage-file` handler：从 `writeConfigFile(name, data)` → `fetch('/api/config/' + name, { method: 'PUT', body: JSON.stringify({ data }) })`

preload/index.ts 里：
- 新增 `daemon.config.read(name)` / `daemon.config.write(name, data)`，走同一个 HTTP 端点
- 渲染层里直接用 window.daemon.config（如果需要的话）

### 不改什么

- `commonJobConditionConfigWindow.ts` / `resumeEditor/ipc.ts` / `readNoReplyReminderLlmMock/ipc.ts` ——
  它们调的是 `readConfigFile('xxx')` / `writeConfigFile('xxx', payload)`，只要把 import 改成从
  daemon HTTP 取，调用方完全不变
- 测试文件——mock 底层 import 即可，调用方断言不变

## 验证

- daemon tsc + ConfigService 单测（atomic write / 白名单校验 / 文件不存在 / JSON 非法）
- ConfigController e2e（通过 HTTP 读写，验证文件系统实际落盘 + mtime 更新）
- UI 侧改完后，所有原来 mock runtime-file-utils 的测试改成 mock daemon fetch
- 全量 vitest run 通过
