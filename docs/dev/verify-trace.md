# verify-trace 探针（开发/验收用，默认不启用）

一套诊断探针，把关键事件按 JSONL 追加到：

```
<GEEKGEEKRUN_HOME>/log/verify-trace.jsonl
```

默认运行时目录是 `~/.geekgeekrun`。探针**只在** `GGR_VERIFY_TRACE=1` 时生效；未设置时
只是一次空函数调用，不影响生产行为。源码里**没有**保留这套探针。

机器可读清单：[`verify-trace.manifest.json`](./verify-trace.manifest.json)（事件名、
等待标签、各文件的函数锚点）。AI Coding 工具恢复前先读它。

## ⚠️ 补丁是快照，位置会漂移

[`verify-trace.patch`](./patches/verify-trace.patch) 是按 2026-11-22 的代码上下文生成的。
只要相关函数被重命名、挪动、格式化，或 KI-44 那段修复继续改，`git apply` 就可能失败或
只打上一部分。它**不是**长期稳定的 API。

处理顺序：

1. 先试三方合并：

   ```bash
   git apply --3way docs/dev/patches/verify-trace.patch
   ```

2. 仍然失败时，不要用 `--reject` 留下半套探针；改走下面的「手工补回」：
   - 把 [`verify-trace.mjs`](./verify-trace.mjs) 复制为 `packages/utils/verify-trace.mjs`；
   - 按清单在各函数里加调用（事件名与字段照抄）。
3. 如果代码已经稳定、希望重新生成补丁：分别保留「干净版」和「探针版」两份文件，
   用
   `diff -u --strip-trailing-cr --label a/<path> --label b/<path> 干净版 探针版`
   重新拼出补丁，并 `git apply --check` 验证。

## 给 AI Coding 工具的恢复指南

如果用户要求“恢复 verify-trace 探针”，按本节执行；不要凭记忆凭行号直接改。

可复制的提示词：

> 请恢复 verify-trace 调试探针。先读 `docs/dev/verify-trace.md`、
> `docs/dev/verify-trace.manifest.json`、`docs/dev/verify-trace.mjs` 和
> `docs/dev/patches/verify-trace.patch`。优先 `git apply --3way`；若补丁因代码漂移
> 失败，**不要**用 `--reject` 留半套，改按文档「手工补回清单」与 manifest 的
> `anchors` 用 grep 定位函数名，先建 `packages/utils/verify-trace.mjs`，再加 import、
> `tracedWait` 与各 `verifyTrace` 调用。只加探针，不改业务行为；`tracedWait` 的
> promise 必须在 `click()` 之前创建。完成后按「恢复完整性自检」验证，并在调试结束
> 后撤回探针，不要提交应用后的状态。

### 执行顺序

1. 读文档、manifest、模块模板、补丁。
2. `git apply --check docs/dev/patches/verify-trace.patch`；通过则 `git apply`（或
   `git apply --3way`）。
3. 补丁失败时：
   - 不要 `git apply --reject`，也不要只加一半；
   - 把 `docs/dev/verify-trace.mjs` 复制为 `packages/utils/verify-trace.mjs`；
   - 按 manifest 的 `anchors` 用 `grep -n "<函数名>"` 定位，逐处补 import / 辅助函数 /
     调用（事件名与字段见「事件一览」和「手工补回清单」）；
   - 行号会变，**函数名和注释锚点才是稳定入口**。
4. 只改探针相关行。`git diff` 里应只有 import、`tracedWait`、`verifyTrace` 调用
   （以及主进程 IPC 的 `verify-trace` channel）；不应出现业务逻辑变化。
5. 跑「恢复完整性自检」。
6. 调试完撤销：`git apply -R`，或按清单逐处删除；**不要把应用后的探针状态提交**。

### 锚点（用 grep 找，不要用行号）

| 文件 | grep 锚点 |
|---|---|
| `packages/geek-auto-start-chat-with-boss/index.mjs` | `classifyLlmListJobs`、`markJobAsNotSuitInRecommendPage`、`toRecommendPage`、`waitAndHandleChatSuccess` |
| `packages/mock-boss-site/server/ai-filter-verification.mjs` | `preflight(`、`createTask(`、`runTask(`、`getPreviewState(` |
| `packages/ui/src/main/index.ts` | 顶层 `ipcMain.on('verify-trace'` |
| `PromptAuthoringPanel.vue` | `buildPrompt`、`applyPreview`、`openWizard`、`requestRules`、`applyRules` |

### 恢复完整性自检

```bash
# 1) 模块存在
test -f packages/utils/verify-trace.mjs

# 2) 事件调用：与 manifest.events 对照；缺哪个补哪个
grep -R "verifyTrace('" \
  packages/geek-auto-start-chat-with-boss/index.mjs \
  packages/mock-boss-site/server/ai-filter-verification.mjs \
  packages/ui/src/renderer/src/features/filter-authoring/PromptAuthoringPanel.vue

# 3) 五个等待标签都在
grep -o "tracedWait(.\{0,40\}" packages/geek-auto-start-chat-with-boss/index.mjs

# 4) 语法与静态检查
node --check packages/geek-auto-start-chat-with-boss/index.mjs
pnpm verify
pnpm verify:typecheck-ratchet

# 5) 重新打包并实跑：确认 JSONL 有事件、业务行为没变
pnpm --filter geekgeekrun-ui build:unpack
GGR_VERIFY_TRACE=1 ./packages/ui/dist/win-unpacked/geekgeekrun.exe
grep -c '"event"' ~/.geekgeekrun/log/verify-trace.jsonl
```

### 验收标准

- `packages/utils/verify-trace.mjs` 存在，且 `GGR_VERIFY_TRACE` 未设置时零副作用；
- manifest 里的每个事件都能在对应文件中 grep 到，5 个等待标签齐全；
- `pnpm verify` 与类型棘轮通过；打包后实跑能生成 `verify-trace.jsonl`；
- `git diff` 无业务逻辑改动；
- 调试结束后探针已撤回，工作区不含探针状态。

### 不要做

- 不要 `--reject` 后带着不完整的探针继续；
- 不要把探针提交、不要把它留在生产分支；
- 不要在日志里写 Prompt 正文、Cookie、密钥或模型思考内容；
- 不要为了“让补丁好打”而移动业务代码。

## 应用与撤销

```bash
# 应用（可选 --3way）
git apply docs/dev/patches/verify-trace.patch

# 用完撤掉；不要把应用后的状态提交
git apply -R docs/dev/patches/verify-trace.patch
```

为什么不用 `git stash`：stash 会把同一批未提交的修复、窗口行为、E2E 一起收走；补丁只
包含探针本身，能长期留在仓库里，也能单独撤。

## 手工补回清单（补丁打不上时用）

模块模板：[`verify-trace.mjs`](./verify-trace.mjs) → 复制到 `packages/utils/verify-trace.mjs`。

| 文件 | 位置 / 函数 | 要加的内容 |
|---|---|---|
| `packages/utils/verify-trace.mjs` | — | 直接复制模板；`verifyTrace(event, data)` 追加 JSONL，只在 `GGR_VERIFY_TRACE=1` 时生效，8MB 上限 |
| `packages/geek-auto-start-chat-with-boss/index.mjs` | 顶部 | `import { verifyTrace }`；加 `tracedWait(promise, label, data)` 辅助函数（只附加 `.catch` 记录 `wait-timeout`，不改变 promise 拒绝行为） |
| 同上 | `classifyLlmListJobs` 的缓存调用之后 | `worker-llm-list`：`jobs/cached/requested/cacheEnabled` |
| 同上 | `markJobAsNotSuitInRecommendPage` 的 reasons / save 等待 | 用 `tracedWait(..., 'not-suit-reasons' / 'not-suit-save')` 包住 `waitForResponse` |
| 同上 | `toRecommendPage` 的职位来源切换等待 | `tracedWait(..., 'source-switch', { sourceIndex })` |
| 同上 | 算出 `salaryTypeMismatchIds` 之后 | `salary-type-gate`：`mode/allowedTypes/strategy/candidates/applied/sample` |
| 同上 | 点职位卡后的详情等待 | `tracedWait(..., 'job-detail', { jobId })`；谓词里对每个详情响应记 `detail-response`；点击前记 `detail-click` |
| 同上 | `classifyJobDetailWithCache` 之后 | `worker-llm-detail`：`jobId/cached/status` |
| 同上 | 开聊的 `createAddFriendResponsePromise` | `tracedWait(..., 'chat-add-friend', { jobId })` |
| 同上 | 开聊成功后关闭招呼弹窗处 | `chat-dialog-close`：`found` |
| `packages/mock-boss-site/server/ai-filter-verification.mjs` | 顶部 / `createAiFilterVerificationService` | import；`lastPreviewPromptHash` 变量 |
| 同上 | `preflight()` / `createTask()` / `runTask` 的 `finally` | `ai-preflight` / `ai-eval-start` / `ai-eval-done` |
| 同上 | `getPreviewState()` | Prompt hash 变化时记 `preview-prompt-state`（含 `jobsWithResult`） |
| `packages/ui/src/main/index.ts` | 顶部 | `ipcMain.on('verify-trace', ...)` → `verifyTrace`，给渲染层落盘 |
| `PromptAuthoringPanel.vue` | 脚本/模板 | `trace()` helper；`buildPrompt` → `prompt-preview-open`；`applyPreview`/取消 → `prompt-preview-apply/cancel`；`openWizard` → `wizard-result/cancel`；`requestRules` → `rule-preview-open`；`applyRules`/取消 → `rule-preview-apply/cancel`；无模型 → `rule-generate-no-llm` |

事件字段的完整定义见下方事件表；补丁里的调用就是这些字段的现成写法。

## 启动方式

```powershell
$env:GGR_VERIFY_TRACE = "1"
# 可选：同时把 worker/daemon 的 console 写入 <运行时目录>/log/log.log
$env:GEEKGEEKRUN_ENABLE_LOG_TO_FILE = "1"
.\packages\ui\dist\win-unpacked\geekgeekrun.exe
```

探针覆盖主进程、渲染层、worker 和 mock 预览服务；它们都从启动进程继承
`GGR_VERIFY_TRACE` / `GEEKGEEKRUN_HOME`。

## 事件一览

| event | 来源 | 关键字段 / 用途 |
|---|---|---|
| `ai-preflight` | mock 预览服务 | `total`、`cachedCount`、`listBatches`、`detailCalls`、`promptHash` |
| `ai-eval-start` / `ai-eval-done` | mock 预览服务 | 批量评估的实际缓存命中/模型请求数（`counts.cached/requested`） |
| `preview-prompt-state` | mock 预览服务 | Prompt 变更后新口径下已有结果的职位数（`jobsWithResult`） |
| `worker-llm-list` | worker | 列表阶段 `cached` / `requested` |
| `worker-llm-detail` | worker | 详情阶段 `cached`、`status` |
| `salary-type-gate` | worker | `mode`（regex/ai）、`allowedTypes`、`strategy`、`candidates`、`applied`、样例薪资 |
| `detail-click` / `detail-response` | worker | 点击目标 jobId 与详情响应 URL，用于排查“点了没请求/响应错位” |
| `chat-dialog-close` | worker | 开聊后是否找到并关闭招呼弹窗 |
| `wait-timeout` | worker | 哪个 30s 等待超时（`label`：`job-detail` / `chat-add-friend` / `source-switch` / `not-suit-*`） |
| `prompt-preview-open/apply/cancel` | 渲染层 | Prompt 工具链的打开/应用/取消（只有长度，不含正文） |
| `wizard-result` / `wizard-cancel` | 渲染层 | 向导完成/取消 |
| `rule-preview-open/apply/cancel`、`rule-generate-no-llm` | 渲染层 | 反向生成的前后端状态 |

## 使用示例

```bash
# 最近一次 30s 超时发生在哪个等待
grep wait-timeout ~/.geekgeekrun/log/verify-trace.jsonl

# 列表/详情的缓存命中情况
grep -E 'worker-llm-(list|detail)' ~/.geekgeekrun/log/verify-trace.jsonl

# 计薪类型门槛（regex 模式时 applied=true）
grep salary-type-gate ~/.geekgeekrun/log/verify-trace.jsonl

# 批量评估的实际结果
grep -E 'ai-(preflight|eval-start|eval-done)' ~/.geekgeekrun/log/verify-trace.jsonl
```

## 限制与注意

- 8 MB 上限；超过后不再追加。
- 不记录 Prompt 正文、Cookie、模型思考内容；只有哈希、长度、计数、职位 id/薪资文案。
- `verifyTrace` 内部吞掉所有异常；`tracedWait` 只附加 `.catch` 记录，不改变原 promise
  的拒绝行为。
- 若在补丁应用后改了代码，撤销时用 `git apply -R` 可能也失败；此时按清单手工删除对应
  调用，或 `git checkout` 掉相关文件后重新应用。
