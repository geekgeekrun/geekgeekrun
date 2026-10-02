## Why

> **回溯立项**：实现已先行落地（`fdefc70`），此处补齐规范工件。

用户反馈：BOSS 卡片上**没有活跃时间**的职位照样被投递，而这类职位不应当投递。

活跃度判定把活跃时间文案映射到一条有序枚举（`activeDescList`，
1 = 半年前活跃 … 13 = 刚刚活跃），用户划一条线，线上（含）的算不活跃。
原实现只处理了**空字符串**一种缺失形态：

```js
if (activeTimeDescForCompare === '') activeTimeDescForCompare = '半年前活跃'
const indexOfActiveText = activeDescList.indexOf(activeTimeDescForCompare)
if (range > 0 && indexOfActiveText > 0 && indexOfActiveText <= range) { 判为不活跃 }
```

页面拿不到活跃时间时，`activeTimeDesc` 也可能是 `null` / `undefined`——
它们走不进 `=== ''` 分支，`indexOf(null)` 得到 **-1**，`-1 > 0` 为假，
于是**整个判定被跳过**，职位当作活跃度合格放行。

同一个洞还盖着另一种情况：**BOSS 改了活跃时间文案**（出现枚举里没有的说法）时，
`indexOf` 同样返回 -1，同样被当成活跃——而这一种更隐蔽，它会在某天 BOSS 改版后
让活跃度筛选**整体失效**，而没有任何提示。

两种形态在真实数据里都存在：用户本地库 `boss_active_status_record.lastActiveStatus`
为 NULL 的 88 条、为空串的 404 条。

主 spec 现有措辞写的正是这个窄口径：「活跃度缺失（`activeTimeDesc` 为空）MUST 被视为
『半年前活跃』」——只说了「为空」。

## What Changes

**凡是解析不出活跃度的，一律按最不活跃处理。** 覆盖四类：
`null` / `undefined` / 空与纯空白 / 枚举里没有的文案。

两类缺失要**区分响度**：

- 「页面没给」不告警——常见现象，刷屏会淹没真信号；
- 「给了但枚举不认识」**告警**——它意味着枚举该更新了，不吭声的后果是
  所有职位都被判为不活跃，表现为「突然什么都投不出去」，又是一个查不到线索的静默故障。

判定提取为 `boss-activeness.mjs` 纯函数并补 29 例单测。

### 不做的事

- **不改「用户关掉活跃度筛选时不拦」这条**。线 ≤ 0 表示用户不在乎活跃度，
  此时连「拿不到活跃时间」也不该拦——那是自作主张。
- **不改 `activeDescList` 的内容**，也不去猜未知文案的档位。
  未知就是未知，按最不活跃处理并出声，比猜一个档位诚实。

## Capabilities

### Modified Capabilities
- `auto-chat-core`：活跃度判定对「解析不出」的处置

### New Capabilities
- 无

## Impact

```
新增：
  packages/geek-auto-start-chat-with-boss/boss-activeness.mjs       + 29 例单测

修改：
  packages/geek-auto-start-chat-with-boss/index.mjs   活跃度判定收口到该模块

依赖：无新依赖
```
