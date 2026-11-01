## Context

解读弹窗的深度思考块目前是固定展开的 `<blockquote>`，内容由模型返回，长度不可控。用户希望像 Markdown 引用一样展示，但可以折叠。原生 `<details>/<summary>` 自带展开/折叠语义与键盘可访问性，不需要额外状态管理。

## Goals / Non-Goals

- Goals：默认展开、可点击折叠；空串/纯空白时不渲染整块；保持灰色引用样式。
- Non-Goals：不改变规则预览的 tooltip；不改变推理内容提取或 IPC 结构。

## Decisions

### D1 · 原生 details/summary，默认展开

```html
<details v-if="hasReasoning" class="filter-explanation__reasoning" open>
  <summary class="filter-explanation__reasoning-summary">深度思考</summary>
  <div class="filter-explanation__reasoning-body">{{ reasoning }}</div>
</details>
```

`open` 让首次出现保持展开，点击 summary 由浏览器原生折叠；不引入额外的 `ref` 或事件，避免与弹窗重开时的状态同步问题。

### D2 · trim 后再判断是否渲染

`hasReasoning = computed(() => reasoning.value.trim().length > 0)`。服务商返回空串、换行或空格时整块不渲染，避免留下空白条。

### D3 · 样式沿用引用块

`details` 保留左侧 3px 灰边、浅灰底、灰色文字；summary 加粗并可点击；body 最大高度 200px、超出滚动、`white-space: pre-wrap`。

## Risks / Trade-offs

- 不同浏览器/Electron 的 summary 默认三角标记样式略有差异，保留原生标记以保证可发现性。
- 折叠状态在重新请求后会重置为展开（元素重新挂载），符合“有新内容先展示”的预期。
