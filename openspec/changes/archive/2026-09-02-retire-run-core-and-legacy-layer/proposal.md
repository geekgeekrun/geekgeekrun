## Why

P0–P8 全部归档后，蓝图①提到的两件事已完成：
1. daemon 跑起来了（NestJS + HTTP + WS），进程组清理 / 单例锁 / IdleSupervisor / RestartPolicy 全在
2. sqlite-plugin 成了 daemon 的 HTTP client，Puppeteer 清理 + 熔断状态机也落地了

但 P8 收尾被截断了——**旧脚手架 `run-core-of-geek-auto-start-chat-with-boss` 还在项目里**：
- `daemon-main.mjs` 是旧 JSONL socket daemon 启动器，根本不引 `packages/daemon`（NestJS）
- `main.mjs` 是旧 worker 入口，还在用 `new SqlitePlugin()`（sqlite-plugin 迁移后已变成 HTTP client，不再有 DataSource，直接 reject）
- root `package.json` 的 `start` 脚本还指向这个旧启动器
- protocol 包的 legacyExitCode 层（35 行 + 5 个导出函数 + 14 项旧枚举）挂在这两个旧消费方上

继续留着的风险：
- 开发者误以为 `pnpm start` 能启动"真正的"daemon，实际启动的是旧 JSONL daemon（和 ui 现在用的不是同一个）
- legacyExitCode 函数在 protocol 包里白白占位置（resolveExitReason 内部仍需要 legacy→code 映射做兜底，但外部导出层可以缩）
- 新增代码时看到这两个包，难以判断哪个是"新的"

## What Changes

纯删除 + 改脚本：

| 删除 | 说明 |
|---|---|
| `packages/run-core-of-geek-auto-start-chat-with-boss/` 整个包 | 旧脚手架：daemon-main.mjs（JSONL socket daemon）+ main.mjs（旧 worker 入口）+ enums.mjs（旧枚举） |
| `packages/ui/src/common/enums/auto-start-chat.ts` | 旧枚举派生层，唯一外部消费方被删后自身也可删 |
| `packages/ui/src/common/enums/auto-start-chat.test.ts` | 同上，测试一起删 |

| 修改 | 说明 |
|---|---|
| root `package.json` `start` 脚本 | `node packages/run-core/daemon-main.mjs` → `node packages/daemon/dist/index.js` |
| `packages/protocol/exit-reasons.mjs` | 删除 legacyExitCode 外部导出层：5 个函数 + 旧枚举构建；**保留内部 legacy→code 映射**（resolveExitReason 兜底仍用） |
| `packages/protocol/exit-reasons.test.mjs` | 对应测试删除 |
| `.openspec.yaml`（本 change） | 加 `skip_specs: true`，因为没有新/改 capability（纯删代码） |

## Capabilities

### New Capabilities
- _(none — 纯删除)_

### Modified Capabilities
- _(none — 运行时行为不变，仅删死代码)_

## Impact

```
删除：
  packages/run-core-of-geek-auto-start-chat-with-boss/  (整个目录)
  packages/ui/src/common/enums/auto-start-chat.ts
  packages/ui/src/common/enums/auto-start-chat.test.ts

修改：
  package.json                              (start 脚本)
  packages/protocol/exit-reasons.mjs        (legacy 导出层)
  packages/protocol/exit-reasons.test.mjs   (对应测试)

依赖：
  无新依赖
  run-core 包自身依赖 sqlite-plugin / protocol / utils — 这些依赖不再需要被 run-core 消耗，但包级依赖关系不变
```
