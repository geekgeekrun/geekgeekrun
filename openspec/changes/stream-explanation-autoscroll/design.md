## Context

解读弹窗的两个区域各有 `max-height` 与 `overflow: auto`：「深度思考」正文 200px，解读正文 60vh。流式增量直接追加到 `reasoning` / `explanation`，Vue 重渲染后滚动位置不变，内容一多就看不到最新增量；用户手动上滚后也没有“暂停跟随”的概念。当前也没有任何“正在输出”的视觉提示。

## Goals / Non-Goals

- Goals：流式期间自动跟随最新内容；用户上滚后暂停、回到底部附近恢复；两个区域独立；正在输出的区域有闪烁光标，结束后隐藏。
- Non-Goals：不改动流式协议、IPC、输出预算与错误处理；不做打字机逐字动画；不改变弹窗高度与布局；不引入第三方滚动库。

## Decisions

### D1 · “跟随”用距底部距离判定，阈值 40px

每个滚动区域在 `scroll` 事件里计算 `scrollHeight - scrollTop - clientHeight`：

- `<= 40` 视为跟随状态；
- `> 40` 视为用户离开底部，暂停跟随。

每次增量渲染后（`nextTick`）仅当跟随状态为真时执行 `scrollTop = scrollHeight`。程序化滚动会落到底部，距离为 0，天然保持跟随；内容增长本身不触发 `scroll` 事件，因此不会把“跟随中”误判为“用户上滚”。不需要区分程序化滚动与用户滚动，也不需要监听滚轮方向。

### D2 · 两个区域各自独立

「深度思考」正文与解读正文分别持有元素 ref 与跟随标志，各自绑定 `scroll` 事件与内容 watcher。一个区域被用户上滚暂停时，另一个区域继续跟随。

### D3 · 光标由“当前活动通道”驱动

请求开始时 `activeStream = null`；收到 `reasoning` 增量置为 `'reasoning'`，收到 `content` 增量置为 `'content'`；请求成功或失败后清空。

- 「深度思考」正文末尾仅在 `activeStream === 'reasoning'` 时渲染光标；
- 解读正文末尾仅在 `activeStream === 'content'` 时渲染光标；
- 尚未收到任何增量时两个区域都还没有渲染，不显示光标。

光标不使用 `loading` 单独判断，避免“已收到正文但请求仍在等待最终返回值”时把光标留在思考区。

### D4 · 光标用装饰性 span + scoped CSS

在文本容器内、文本之后渲染一个空 `span.filter-explanation__caret`（`aria-hidden="true"`）：

- `display: inline-block; width: 2px; height: 1em; margin-left: 2px; vertical-align: text-bottom;`
- `background: #66c5ac;`
- `animation: filter-explanation-caret-blink 1s step-end infinite;`，`0%/100%` 不透明、`50%` 透明。

`<pre>` 与 `white-space: pre-wrap` 容器里文本和光标之间不留模板换行，避免输出里混入空白。光标不参与 `{{ }}` 插值，复制文本时不会被带入。

## Risks / Trade-offs

- 40px 阈值是经验值：太小容易误恢复，太大则用户回到底部附近仍不跟随。取 40px 兼顾两者。
- happy-dom 没有真实布局，`scrollHeight/clientHeight` 恒为 0；组件单测用 `Object.defineProperty` 模拟尺寸，真实滚动行为交给 E2E。
- 用户折叠「深度思考」时，区域仍会随增量更新 `scrollTop`，但不可见；重新展开后停在底部，符合“跟随”预期。
- 最终返回值覆盖流式拼接内容时，若文本一致 watcher 可能不触发，但此时滚动位置已在底部，无需额外处理。
