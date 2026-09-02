## schedules.json 格式（正式化）

```jsonc
{
  "schedules": [
    {
      "id": "sched-001",
      "taskName": "GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN",
      "intervalMinutes": 1440,       // 24h，按自然日对齐
      "nextRunAt": 1725120000000,    // epoch ms
      "enabled": true,
      "lastRunAt": 1725033600000,    // 上次实际触发
      "lastTaskId": "task-abc123",
      "lastError": null              // 上次 spawn 失败的原因（可选）
    }
  ]
}
```

**设计决策**：
- 不用 cron——固定间隔 + 自然日对齐足够 MVP；要支持 cron 时再加 `cron` 字段且与 `intervalMinutes` 互斥
- `nextRunAt` 是 daemon **写入并维护**的——spawn 前更新为 `now + intervalMinutes`，下次扫描据此判断
- `lastRunAt` / `lastTaskId` / `lastError` 是**观测字段**——daemon 写但不用于判定
- 不在 schedules.json 里存 task 的完整参数（taskName 足够，参数存在别处）

## ScheduleService 扫描循环

```
setInterval(() => {
  1. 读 schedules.json（走 ConfigService.get('schedules.json') 或直接 fs.readFileSync）
  2. 过滤 enabled === true && nextRunAt <= Date.now()
  3. 对每条：
     a. 更新 nextRunAt = Date.now() + intervalMinutes（先更新，防重复触发）
     b. 写回 schedules.json
     c. 调 TaskManagerService.start({ workerType: schedule.taskName, scheduledBy: schedule.id })
     d. 记录 lastRunAt + lastTaskId
  4. 写回 schedules.json（带 lastRunAt / lastTaskId）
}, 60_000)  // 60s 扫一次
```

**竞态处理**：
- `nextRunAt` 在 spawn 前先写回——即使 spawn 挂了、daemon 重启，这条 schedule 也不会在同一窗口被重复触发
- 定时器 60s 粒度足够——24h 间隔的任务不会出现"多轮扫到同一触发点"的问题
- 如果将来需要分钟级精度，可以把扫描间隔调小 + 在内存里维护一个 min-heap

## ScheduleController 端点

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/schedules` | 返回全部 schedules |
| POST | `/api/schedules` | 新增 schedule，自动分配 id + nextRunAt = now + intervalMinutes |
| PUT | `/api/schedules/:id` | 更新 schedule（interval/enabled/taskName），nextRunAt 不变除非显式传 |
| DELETE | `/api/schedules/:id` | 删除 schedule |
| POST | `/api/schedules/:id/run-now` | 立即触发一次（测试用） |

ScheduleController 内部调 ScheduleService 的公开方法，ScheduleService 自己维护 schedules.json + 扫描循环。

## 和 IdleSupervisor 的关系

IdleSupervisor 现在靠 `readScheduleCount()` 判断"有没有定时任务"——ScheduleService 落地后：
- `readScheduleCount()` 仍然可用（它只是读 schedules.json 的长度）
- IdleSupervisor 不需要改——ScheduleService 写 schedules.json，IdleSupervisor 读 schedules.json
- 如果将来 ScheduleService 改成内存表（更高效），那 `readScheduleCount()` 也要改成调 ScheduleService API

## 和 autostart-on-login 的关系

autostart-on-login 是独立 change——daemon 在用户登录时自动启动后，ScheduleService 自然会读到 schedules.json 并按计划触发。两个模块零耦合。

## 验证

- ScheduleService 单测：扫描循环 + fake timers（nextRunAt 判断 + 触发逻辑 + 不重复）
- ScheduleController e2e：CRUD 通过 HTTP + schedules.json 文件系统实际变更
- 扫描循环和 spawn 的竞态：daemon 重启后不会重复触发已触发的 schedule
- 全量 vitest run 通过
