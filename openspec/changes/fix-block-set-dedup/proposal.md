## Why

> **回溯立项**：实现已先行落地（`22349f6` + `4b758dc`），此处补齐规范工件。

清理 `openspec/KNOWN-ISSUES.md` 的存量缺陷，并在过程中发现两件比 backlog 记载
**严重得多**的事。

**一、跨轮次去重整个失效（backlog 完全没记）。**
`sqlite-plugin` 的 `mainFlowWillLaunch` 在 P9 端点化时被改成 stub：只打一句
「历史记录查询 stub 返回空，过滤可能不生效」就返回，注释写着「正确做法是让 daemon
暴露 GET 端点」。那些端点后来确实落地了，但这段没跟着恢复。于是规范
`data-persistence`「持久层作为跨轮次记忆回灌屏蔽集合」完全不成立：
**每一轮都从空屏蔽集合开始**，对 30 天内已聊过的 boss 重复开聊。

**二、六个助手窗口在打包产物里加载不到渲染页。**
拼路径用了 `../../`，正确是 `../`。开发态走 `ELECTRON_RENDERER_URL` 所以看不出来，
只在打包产物上暴露——而 E2E 自 2026-08-31 起就因构建断了跑不起来。
初次跑通 E2E 时 9 个失败全部源于此。

**三、KI-2 的记载一半是误报。** 详见 design.md D1。

## What Changes

- 恢复跨轮次回灌（按规范：近 7 天标记记录分策略灌入、近 30 天开聊记录每 200 个一批查 boss）。
- 修 `:1484` 的跨键域 `.includes`（KI-2 真缺陷）。
- 修六个助手窗口的 renderer / preload 路径。
- KI-3 / KI-5 / KI-6 / KI-8 逐条修复；KI-4 消歧但不改行为。
- 修 RestartPolicy 熔断决策里恒为 0 的计数。
- 稳定一个既有 flake（`ui-requests.service.test.ts` 的固定 10ms 等待）。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
- `desktop-app`: 新增一条 requirement——「窗口加载渲染页的路径以打包产物布局为准」。
  这类缺陷开发态完全看不出来，必须由规范与 E2E 共同兜住。

> `data-persistence` 的跨轮次回灌 requirement **已存在**，本变更是让代码追上它，
> 不改规范。

## Impact

- **行为**：跨轮次去重恢复生效（用户可见：不再对最近聊过的 boss 重复开聊）；
  六个助手窗口在打包产物里能正常显示；更新检查在多同后缀资产时不再静默失效。
- **验证**：`pnpm test:e2e` **53 passed / 0 failed / 3 skipped**
  （修复前 42 / 9 / 3）。六条门槛全绿，1020+ 单测，Lines 81.16%。
- **风险**：跨轮次回灌恢复后，首轮会比之前跳过更多岗位——这是**恢复应有行为**，
  不是回归。
