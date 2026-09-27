## Context

一个长期为红的门槛等于没有门槛。但把它改绿有两条路：补测试，或放宽标准。
本变更的前提是**不放宽标准**——门槛 80% 不动，排除项只在有独立理由时才加，
且逐项写明理由。

## Goals / Non-Goals

**Goals**
- 让覆盖率数字**可信**（针对源码统计，而不是被双模块实例稀释）。
- 让 `pnpm test:coverage` 绿，并纳入 CI。

**Non-Goals**
- 不追求高覆盖率本身。新增的测试都对应真实逻辑，不写只为触达行数的用例。
- 不下调 80% 门槛。

## Decisions

### D1：用 vitest alias 指向源码，而不是在 `test:unit` 前加 daemon build

加 build 也能解决「测旧产物」，但解决不了覆盖率稀释（仍是两个模块实例），
而且每次跑单测都要等一次 tsc。alias 两个问题一起解决，且更快。

### D2：`features/*/window.ts` 排除，`ipc.ts` / `standalone.ts` 不排除

判据是「有没有独立于 Electron 的可测逻辑」，而不是「好不好测」。
`window.ts` 是纯 BrowserWindow 装配（建窗、loadURL、show/focus）——与既有被排除的
`main/window/**` 是同一类，实际上就是同一批代码换了路径。
`ipc.ts` 有幂等注册与摘除逻辑（`d7b701e` 修过一次真实缺陷），
`standalone.ts` 有取参与类型收窄逻辑，两者都补了测试。

### D3：renderer store 的 try/catch 是产品修复，不是测试适配

`getRunningTasks` 由模块级 `setInterval` 每 2 秒驱动，直接解引用全局 `electron`
且无 try/catch，而相邻的 `checkUpdate` 有。测试环境拆除后定时器再触发即成
unhandled rejection；但运行期一次 IPC 失败同样不该升级成未处理的拒绝。
两者本就该一致。

## Risks

- **余量只有 0.6%**：新增未测代码会立刻让门槛转红。这是设计意图（逼新代码带测试），
  但若频繁误伤，应当补测试而不是调门槛。
- **alias 让测试与生产的模块解析路径不同**：生产走 dist，测试走 src。
  两者由 `tsc` 保证一致；真正的产物验证在 `build` 与 E2E。

## Migration Plan

无迁移。
