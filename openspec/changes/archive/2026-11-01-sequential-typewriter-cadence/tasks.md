## 1. 顺序打字

- [x] 1.1 每个 300ms 周期只推进一个区域：深度思考队列非空先打思考，否则打正文
- [x] 1.2 节奏改为每 0.3 秒随机上屏 5-10 字；定时器生命周期与空队列等待规则不变
- [x] 1.3 正文光标仅在深度思考队列清空后显示；思考队列清空后光标移到正文

## 2. 测试

- [x] 2.1 组件单测：假定时器步长改 300ms，字数断言改 5/10；新增“思考未打完正文不上屏”“无思考直接打正文”“光标不提前出现在正文”。验证：21 条通过
- [x] 2.2 既有滚动、结束后打完、前缀对账、失败清空等用例按新节奏适配
- [x] 2.3 E2E：按新节奏复核流式内容与光标用例。验证：`auto-chat-config` 27/27 通过

## 3. 验收

- [x] 3.1 `pnpm test:unit`、`pnpm test:coverage`、`pnpm verify`、`verify:typecheck-ratchet` 通过。结果：176 文件 / 1754 用例，行覆盖率 84.18%；`pnpm verify` 通过；类型错误 114/114
- [x] 3.2 `build:unpack` 后 `auto-chat-config.spec.ts` 通过。结果：27/27（2.4m）
- [x] 3.3 `openspec validate sequential-typewriter-cadence --strict` 通过
