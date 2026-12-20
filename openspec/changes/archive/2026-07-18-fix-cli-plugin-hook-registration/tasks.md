## 1. 修复 CLI hook 定义

- [x] 1.1 在 `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs` 的 `hooks` 对象中新增 `jobDetailIsGetFromRecommendList: new AsyncSeriesHook(['userInfo'])`
- [x] 1.2 在同一 `hooks` 对象中新增 `jobMarkedAsNotSuit: new AsyncSeriesHook(['positionInfoDetail', 'markDetail'])`
- [x] 1.3 确认 `AsyncSeriesHook` 已从 `tapable` 导入（`main.mjs:5` 已导入，未重复）

## 2. 验证

- [x] 2.1 针对性复现验证：以 CLI 的 hooks 集调用真实 `SqlitePlugin.apply()`，修复前抛 `TypeError: Cannot read properties of undefined (reading 'tapPromise')`、修复后正常。注：需先重编译 sqlite-plugin（本地 dist 陈旧、含防御守卫，会掩盖崩溃）——见下方说明
- [x] 2.2 确认无回归：补齐后 `jobMarkedAsNotSuit`（12 处无可选链调用）与 `jobDetailIsGetFromRecommendList` 均已定义，插件回调可正常注册/触发
- [x] 2.3 运行 `openspec validate fix-cli-plugin-hook-registration --type change --strict` 通过

## 3. 收尾

- [x] 3.1 归档后回填 `openspec/KNOWN-ISSUES.md`：KI-1 状态改为 `FIXED`，关联变更填 `fix-cli-plugin-hook-registration`（并补充陈旧 dist 触发条件提示）
