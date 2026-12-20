## Why

蓝图②说 daemon 要有 `/api/schedules` 端点，蓝图 P2 的 IdleSupervisor 里有一条规则：
**"有定时任务则永不空转退出"**——但目前 `schedules.ts` 只有 `readScheduleCount()` 一个空壳，
真正的调度逻辑（定时触发 worker、错过补跑、与开机自启联动）完全不存在。

现状：
- UI 侧如果想加定时任务，只能写 `schedules.json` 文件——但没人读、没人调度
- daemon 的空转退出判定里 `schedules === 0` 这个条件**永远**成立——因为 schedules.json 不存在或为空
- 用户想每天自动跑一次 BOSS 登录 + 自动开始聊天——**做不到**

这是蓝图里明确提到但没落地的功能层：
> "需要确认：cron 表达式还是固定间隔？错过的窗口要补跑吗？开机自启是否随之要做？"

## What Changes

### 调度语义（拍板）

**最小可行版本**：
- 固定间隔（小时/天），不做 cron 表达式（cron 对普通用户太复杂，且需要 node-cron 依赖）
- 错过窗口**不补跑**（daemon 开机时如果下次触发时间已过，跳过）
- 开机自启是独立 change（autostart-on-login），本 change 只负责"daemon 在时按 schedules 调度"

### daemon 侧

新增 `ScheduleService` + `ScheduleController`：
- `schedules.json` 格式：`[{ id, taskName, intervalMinutes, nextRunAt, enabled }]`
- 定时器：daemon 每 60s 扫一次 schedules 表，发现有 `nextRunAt <= now && enabled` 的就 spawn task
- 执行：调 `TaskManagerService.start()`（复用现有 task 生命周期）
- 失败处理：spawn 失败记录 + 下一轮再试（不是立即重试，避免风暴）
- 调度状态持久化：`nextRunAt` 在 spawn 前更新为 `now + intervalMinutes`（防重复触发）

### schedules.ts 升级

从只读壳升级为完整 schedule 表的读写入口，但**仍不做定时器**——定时器由 ScheduleService 单独负责。

## Capabilities

### New Capabilities
- `ScheduleController`：GET/POST/PUT/DELETE /api/schedules
- `ScheduleService`：定时扫描 + 触发 task + nextRunAt 管理
- `schedules.json` 格式正式化

### Modified Capabilities
- IdleSupervisor 的 `schedules` 计数：从 readScheduleCount() 来，但现在 schedules 是正式表而非空壳

## Impact

```
新增：
  packages/daemon/src/schedules/schedule.service.ts
  packages/daemon/src/schedules/schedule.controller.ts
  packages/daemon/src/schedules/schedule.service.test.ts
  packages/daemon/src/schedules/schedule.controller.e2e.test.ts

修改：
  packages/daemon/src/lifecycle/schedules.ts         (加 schedules.json 读写函数)
  packages/daemon/src/app.module.ts                  (注册 ScheduleController + ScheduleService)

依赖：
  daemon-config-api 先落地（schedules.json 的读写应该走 ConfigService）
  或本 change 可以直接用文件系统（ConfigService 未落地前），留 TODO
```
