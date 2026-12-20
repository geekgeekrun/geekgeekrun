## Context

提醒流程在 `index.ts` 中用 `page.evaluate` 读取 BOSS 页面挂在 DOM 上的 Vue 2 `__vue__`：

- `document.querySelector('.main-wrap').__vue__.$store.state.userInfo`
- `.chat-conversation .chat-record` 的 `__vue__?.boss`
- `.message-content .chat-record` 的 `__vue__.records$` / `?.list$`
- `.chat-conversation` 的 `__vue__?.selectedFriend$`
- `.chat-conversation .chat-im.chat-editor` 的 `__vue__?.conversation$`

Playwright 的 `evaluate` 通过 JSON 序列化回传，Vue 2 的响应式对象带 getter/`__ob__`，部分对象可能含循环引用；直接返回整个对象不可控。

## Goals / Non-Goals

**Goals:**
- 跨进程只传业务需要的标量与普通数组/对象。
- 取不到字段时得到明确的 `null`/默认值，而不是不可序列化的对象。
- 用单测与本地 fixture 页固定映射行为。

**Non-Goals:**
- 不重写提醒的业务判定。
- 不改变 DOM 选择器或游标算法。
- 不为 BOSS 页面建立完整的类型定义。

## Decisions

### D1：在页面内完成映射，而不是取回后再清洗

`page.evaluate` 的返回边界就是序列化边界。应在页面函数里读取 `__vue__` 并直接返回字面量对象，例如：

```js
() => {
  const u = document.querySelector('.main-wrap').__vue__.$store.state.userInfo
  return u ? { encryptUserId: u.encryptUserId, name: u.name, ... } : null
}
```

取回后再 `JSON.parse(JSON.stringify(...))` 不能解决循环引用/函数丢失，且会把不需要的大对象也传出来。

备选：传回后用 `structuredClone`——同样无法处理 Vue 实例与函数。

### D2：显式字段白名单

每类读取定义一个字段列表，只返回业务代码实际读取的字段；未知字段一律丢弃。列表：
- userInfo：`encryptUserId`、`name`（按现有消费方）
- boss：`encryptBossId`、`name`、`title`
- message：`mid`、`style`、`type`、`time`、`text`、`image.originImage.url/height/width`、`isSelf`、`status`
- conversation：`encryptJobId`、`bothTalked`（按现有判定）
- selectedFriend：`positionName`（按现有职位类型过滤）

若实现时发现业务代码还读了别的字段，先补进白名单再改代码，不允许退回「返回整个对象」。

### D3：类型与测试

为映射结果定义窄接口；映射函数保持在 Node 侧可测（输入 fixture 的 `__vue__` 形状，输出普通对象）。另加一条本地 HTML fixture 的 Playwright 测试，验证 `evaluate` 返回值确实可 JSON 序列化、无 `undefined` 字段。

## Risks / Trade-offs

- **[字段漏掉导致判定变化]** → 用真实 BOSS 的多轮运行作为最终验收；单测固定当前消费字段。
- **[BOSS 页面结构变化]** → 取不到时返回 `null`，流程按现有「找不到候选」路径处理，不抛序列化错误。
- **[测试无法完全模拟 BOSS]** → 本地 fixture 只验证序列化边界，真实页面验收仍单列任务。

## Migration Plan

逐处替换 `page.evaluate` 返回值，保持字段名与判定逻辑不变；每替换一处跑对应单测。回滚时恢复原 evaluate 表达式即可。

## Open Questions

（无）
