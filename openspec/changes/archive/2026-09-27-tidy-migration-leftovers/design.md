## Context

这些项单独看都够不上立项，但放着不管会持续产生误导——尤其是陈旧注释和零消费方
的导出，它们会让下一个读代码的人相信一件不成立的事。

## Goals / Non-Goals

**Goals**：清掉迁移留下的痕迹，并让几处「看起来有、实际没有」的保障名副其实。

**Non-Goals**：不做重构，不改变意图行为。

## Decisions

### D1：parser 去重放到 `@geekgeekrun/utils`，而不是让一方 re-export 另一方

`daemon` 与 `sqlite-plugin` 之间**没有运行期依赖**（daemon 只在注释里提到它）。
让任一方 re-export 另一方都会引入新的构建顺序耦合。两者都依赖 `utils`，
那里是天然的归宿。原两处保留为薄 re-export，既有导入路径全部不变。

### D2：写端点用显式类型 + 入参守卫，不引入 class-validator + ValidationPipe

后者要新增两个运行期依赖，而这些端点收的是 BOSS 的深层嵌套原始载荷
（`_jobInfo` 里套 bossInfo / brandComInfo / jobInfo）——DTO 树要么巨大，
要么松到不校验任何东西。这里真正需要的是浅层校验：顶层字段在不在、类型对不对。
**这是对原计划（「换 DTO + ValidationPipe」）的有意偏离，理由如上。**
字段白名单那一层由 service 负责（见 `fix-migration-regressions`）。

### D3：taskId 只补到自动开聊，已读不回暂不动

自动开聊走 Puppeteer，`launch({ userDataDir })` 是一等公民，且该处原本就没有
userDataDir（每次自建临时 profile），加上去不损失任何持久化状态。
已读不回走 Playwright 的 `launch()`，它不暴露 profile 目录；要带 marker 得改成
`launchPersistentContext`——那是行为变更，为一道**第三层**兜底不值得。
差异已在代码注释与本文件中记录。

### D4：marker 字符集白名单，而不是「反正调用方只传 uuid」

「目前只传 uuid」是一个会随时间失效的前提，不是防线。

## Risks

- **日志等级 warn → error 会让既有告警面变大**：这正是目的——按 error 过滤排障时
  此前会漏掉 worker 的全部 stderr。

## Migration Plan

无迁移。`packages/` 下三个只剩 stale `node_modules` 的空目录已删除；
它们未被 git 跟踪，故不出现在 diff 里。
