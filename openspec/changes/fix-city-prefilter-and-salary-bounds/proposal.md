## Why

> **回溯立项**：实现已先行落地（`fcafc88`），此处补齐规范工件。

用户要求核对「投递过程中薪资范围检查逻辑是否正确」，并给了六条用例。

**核对结论：薪资区间判断本身是对的**，六条全部符合预期。但顺着这条线查出一个
**默认模板下就能撞上**的严重缺陷，以及一处极易被「修正」坏掉的写法。

### 一、列表级预筛会把所有岗位都拉黑（KI-24，🔴）

列表级预筛里「按城市提前拉黑」的触发条件是三选一（城市 / 经验 / 薪资
任一维度策略为 `NO_OP` 且该维度启用），而循环体**只按城市**拉黑，
且**没有再检查城市清单是否为空**：

```js
if ((城市…&&城市清单非空) || (经验…) || (薪资筛选已开 && 策略为 NO_OP)) {
  for (const it of jobListData) {
    if (!expectCityList.includes(it.cityName)) blockJobNotSuit.add(it.encryptJobId)
  }
}
```

当触发它的是**薪资或经验**那两条、而用户**没填城市**时，
`![].includes(任何城市)` 恒为真——**列表里每一个岗位都被拉黑**，
一轮下来一个也投不出去，最后报「当前筛选条件下找不到岗位」。

**默认模板正好是这个组合**：`boss.json` 模板的 `expectCityList` 是 `[]`，
`expectSalaryNotMatchStrategy` 缺省即 `NO_OP`。
新用户只要设一个薪资下限、不填城市，就一个岗位都投不出去，
而现象与「这个筛选条件下确实没有岗位」**一模一样**，没有任何线索指向这里。

主 spec 的「职位列表级预筛」照字面写的就是这个有缺陷的行为——
它说「城市不在 `expectCityList` 的职位 MUST 被提前拉黑」，
却没说当触发者不是城市维度时、城市清单为空该怎么办。

### 二、`parseFloat(x) || null` 看着像 bug，其实不能改

期望薪资边界的取值是 `parseFloat(x) || null`。看上去该用 `?? null` 才「正确」——
但 `parseFloat(null)` 得到 **NaN**，而 `??` 只认 `null` / `undefined`，NaN 会原样流下去；
`任何数 <= NaN` 恒为 false，于是「有一侧留空」被悄悄翻译成「所有岗位都不匹配」，
再按 `expectSalaryNotMatchStrategy` 处置——若那是「在 BOSS 上标记不合适」，
后果是把**每一个**看过的岗位都在站上标成不合适。

这是一个**等着被好心人踩的坑**：改动看起来是在修正一处笔误，代价却是静默的。

### 三、两段判断都长在不可测的地方

它们都在 `index.mjs` 里——3600 行的 BOSS 主脚本，在 `coverage.exclude` 里。
而这两件事错了都是**静默**的（少投 / 全不投），最不该没有测试。

## What Changes

- **按城市预筛的前提，必须是用户真的填了城市清单**，无论触发它的是哪一维度。
- `hasIntersection` 遇到 NaN **直接抛错**，不再静默返回 false——
  一个不可能有答案的输入不该伪装成一个确定的答案；这同时钉死了上面第二条的坑。
- 两段判断提取为纯函数模块（`salary-filter.mjs` / `job-prefilter.mjs`），
  **行为不变**，并补 53 例单测。

### 不做的事

- **不改薪资区间的匹配语义**——核对下来它是对的，只是把语义写进规范、写成用例。
- **不给经验/薪资维度补上各自的列表级预筛**。现有代码只实现了城市这一项，
  另两项是否也该在列表级淘汰是产品决定，不在本变更内。

## Capabilities

### Modified Capabilities
- `auto-chat-core`：列表级预筛的前提条件；薪资区间判定的边界语义

### New Capabilities
- 无

## Impact

```
新增：
  packages/geek-auto-start-chat-with-boss/salary-filter.mjs        + 37 例单测
  packages/geek-auto-start-chat-with-boss/job-prefilter.mjs        + 12 例单测

修改：
  packages/geek-auto-start-chat-with-boss/index.mjs   两段判断收口到上面两个模块
  packages/utils/number.mjs                           hasIntersection 对 NaN 抛错
  packages/utils/number.test.mjs                      + 4 例
  packages/daemon/src/ui/ui-requests.service.test.ts  顺带修一个并发下的 flake

依赖：无新依赖
```
