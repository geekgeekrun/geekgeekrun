> **实施说明（2026-09-27）**：本变更此前 3/19，无任何运行时代码。本次实现。
>
> 语义按 proposal 的拍板做小：**固定间隔、错过不补跑、只负责「守护进程在的时候按表调度」**。
> 一处有意偏离见「ScheduleService 内部改调 ConfigService」那条。

## Preconditions

- [x] daemon HTTP/WS 栈已就位（NestJS + AuthGuard）
- [x] IdleSupervisor 已存在，依赖 schedules 计数
- [x] schedules.ts 空壳已存在（readScheduleCount）
- [x] 直接用文件系统读写 schedules.json
      —— 实现即如此（`lifecycle/schedules.ts` 原子写入），不算临时方案
> **决定不做（非任务）**：ScheduleService 内部改调 ConfigService。
> schedules.json 是**调度状态**（nextRunAt/lastRunAt 由守护进程自己高频改写），
> 与用户编辑的配置不是一类东西。经 ConfigService 走一圈只会多一层、且会让每次 tick
> 都广播 config-updated。已加入 ConfigService 白名单供界面读取，但调度自身直接读写。
> ——原先它作为未勾选的任务留在这里，但「决定不做」不是「还没做」，
> 留成空勾选框会让 `openspec validate --archived` 永远拦住这个变更。

## Tasks

### 1. schedules.ts 升级

- [x] 1.1 新增 `readAllSchedules()` → 返回完整 `{ schedules: Schedule[] }` 对象
- [x] 1.2 新增 `writeAllSchedules(list)` → 原子写入（writeFile tmp → rename）
- [x] 1.3 新增 `findById(id)` / `upsertById(id, patch)` / `deleteById(id)`
- [x] 1.4 Schedule DTO：`Schedule = { id, taskName, intervalMinutes, nextRunAt, enabled, lastRunAt?, lastTaskId?, lastError? }`
- [x] 1.5 `readScheduleCount()` 不动——IdleSupervisor 还在依赖它

### 2. ScheduleService

- [x] 2.1 `schedule.service.ts`
  - `start()` → 启动 60s 扫描循环
  - `stop()` → 清理定时器
  - `tick()` → 执行一次扫描（公开方法，测试可直接调）
  - `list()` / `upsert(id, patch)` / `delete(id)` → 管理 schedules 表
  - `runNow(id)` → 立即触发一次（测试用）
  - 核心扫描逻辑：读 schedules → 过滤触发 → 先更新 nextRunAt → spawn task → 写回 lastRunAt

- [x] 2.2 `schedule.service.test.ts`
  - fake timers + 假 TaskManagerService
  - 用例：首次启动时触发 nextRunAt <= now 的 / 不触发 nextRunAt > now 的 / spawn 后 nextRunAt 更新 / daemon 重启不重复触发已触发的 / enabled=false 的跳过

### 3. ScheduleController

- [x] 3.1 `schedule.controller.ts`
  - `@Controller('api/schedules')`
  - GET / POST / PUT / DELETE / POST :id/run-now
  - 复用 AuthGuard

- [x] 3.2 app.module.ts 注册 Controller + Service

### 4. 验证 & 收尾

- [x] 4.1 三包 tsc 零错误
- [x] 4.2 ScheduleService 单测 + ScheduleController e2e
- [x] 4.3 全量 vitest run 通过
- [x] 4.4 OpenSpec validate schedules-engine --strict
- [x] 4.5 git commit

## Acceptance

- daemon 每 60s 扫描 schedules.json，触发到期的任务
- 触发后 nextRunAt 先更新——daemon 重启不会重复触发同一窗口
- 通过 REST 可 CRUD schedules
- IdleSupervisor 看到 schedules.json 非空后永不空转退出
- spawn 失败记录 lastError，不立即重试
