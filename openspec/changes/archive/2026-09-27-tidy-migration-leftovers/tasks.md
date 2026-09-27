## 1. D 组 · 兜底与工装

- [x] 1.1 自动开聊的浏览器临时 profile 目录名带上 taskId（D1）
- [x] 1.2 记录已读不回为何暂不跟进（Playwright `launch()` 不暴露 profile 目录）
- [x] 1.3 process-group 补 marker 机制测试：命中/未命中/字符集不安全/过短
- [x] 1.4 verify-p5-worker-clean.mjs 头部写明检查面边界（起点是 flow 模块，
      不是 worker 的真实进程入口）（D3）

## 2. E 组 · 整洁度

- [x] 2.1 删 `shared/state.js` 的 `userProcessClients`
- [x] 2.2 更新 `session-registry.ts` 的过期 P1/P2 注释
- [x] 2.3 `records.controller` 的 6 个 `@Body() body: any` 换显式类型 + 入参守卫，
      畸形请求返回 400；新增 8 条用例
- [x] 2.4 `killProcessesMatching` / `findProcessesMatching` 加 marker 字符集白名单
- [x] 2.5 修 `task-manager.service.ts` 的奇数缩进，并扫全包确认无同类
- [x] 2.6 删 `packages/` 下三个只剩 stale node_modules 的空目录
- [x] 2.7 `release-ui.yml` 三个构建 job 补 `setup-node@20.16.0`（与 volta.node 一致）

## 3. J 组 · diff 审查发现的整洁度

- [x] 3.1 parser 去重：实现移到 `@geekgeekrun/utils/parser.mjs`（含 .d.mts），
      两处改为薄 re-export，既有导入路径不变
- [x] 3.2 worker stderr 日志等级 warn → error
- [x] 3.3 删 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 的兼容解析
- [x] 3.4 删零消费方的 `AUTO_CHAT_ERROR_EXIT_CODE` 及其误导性迁移注释
- [x] 3.5 `geek-auto-start-chat-with-boss/package.json` 补齐六项幽灵依赖
- [x] 3.6 KNOWN-ISSUES：KI-7 / KI-9 改 FIXED 并注明依据；记下 KI-9 实际范围更大

## 4. 验收

- [x] 4.1 六条门槛全绿
