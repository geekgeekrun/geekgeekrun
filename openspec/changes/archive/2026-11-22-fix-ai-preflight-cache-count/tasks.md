## 1. 预检计数

- [x] 1.1 在 `packages/mock-boss-site/server/ai-filter-verification.mjs` 的 `preflight()` 中：
  列表命中且 `match` 的职位构造详情 entry 并用 `cacheClient.getMany` 查询；详情命中计入
  `cachedCount`，未命中才计入 `detailCalls`。验证：新增单测通过
- [x] 1.2 列表命中且非 `match` 的职位保持计入 `cachedCount`；列表未命中只计入列表批次，
  MUST NOT 猜详情调用。验证：单测覆盖四种组合
- [x] 1.3 详情缓存查询失败按未命中处理，不阻断预检。验证：单测注入失败缓存客户端
- [x] 1.4 确认框按 `useCacheForVerification` 分两种文案：未勾选不展示缓存命中、详情调用待列表
  判定后确定；勾选展示真实命中数。验证：`vite build` + `verify:ai-verification-ui.mjs` 新增
  未勾选断言

## 2. 回归与留档

- [x] 2.1 补 `ai-filter-verification.test.mjs`：列表+详情都命中、列表命中 match 详情未命中、
  列表命中 mismatch、列表未命中、缓存读取失败、不勾选缓存，共 6 例；验证：15 例全部通过
- [x] 2.2 更新 `openspec/KNOWN-ISSUES.md` 的 KI-43 为 FIXED，并补验证记录
- [x] 2.3 `openspec validate fix-ai-preflight-cache-count --strict` 通过
- [x] 2.4 跑 mock 服务端单测与 `pnpm verify:modules`；验证：28 例通过、637 个内部引用全部可解析
- [x] 2.5 `pnpm --filter mock-boss-site verify:ai-verification-ui` 通过；验证：新增「未勾选缓存
  时隐藏缓存命中、详情调用待定」断言后，验收脚本输出「AI 评估预览交互验收通过」
