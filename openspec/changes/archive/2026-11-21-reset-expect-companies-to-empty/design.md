## Context

配置页的状态圆点由 `index.vue` 的 `resetFilterItem` 实现：页面加载完成后把各筛选项字段快照到
`initialFilterSnapshot`，双击时按快照回填。因此「期望投递公司」重置后得到的是用户当前
`boss.json.expectCompanies` 里的名单——对从旧版本升级的用户，这份名单是旧
`target-company-list.json` 在配置版本迁移时写进去的 256 家公司，并非用户当次选择的筛选条件。

`FilterStatusDot.vue` 的提示文案是固定的「双击恢复初始值」，对所有筛选项一视同仁。
新用户模板 `default-config-file/boss.json` 的 `expectCompanies` 已是 `[]`，无需调整。

## Goals / Non-Goals

**Goals:**

- 双击「期望投递公司」圆点得到「不限公司」的空值，语义与「清空这个筛选项」一致。
- 只改这一个筛选项；其它筛选项仍恢复页面加载时的值。
- 不改动任何已有配置，不引入数据迁移。

**Non-Goals:**

- 不改模板、不改 `target-company-list.json` 的回填逻辑、不改 worker 与 daemon。
- 不处理「公司列表模板」下拉的预设项（示例公司/大厂等）。
- 不改输入框的 placeholder 与校验规则。

## Decisions

### D1 按筛选项配置重置目标，而不是整体改成产品默认值

在 `index.vue` 增加一张「重置目标」映射：`expectCompanies` 对应空字符串，其余项继续走
`initialFilterSnapshot`。否决的方案是把所有筛选项都改成恢复产品默认值——这会让「工作地」
「薪资」等真正由用户设置的筛选项失去「撤销本次修改」的能力，且与现有 spec 的语义冲突。

### D2 圆点提示按项区分，避免「双击恢复初始值」与实际行为不符

给 `FilterStatusDot` 增加可选的恢复动作文案（默认「双击恢复初始值」），「期望投递公司」
传入「双击清空」。否决的方案是保持提示不变——提示会明确告诉用户会恢复初始值，而实际是
清空，属于误导。

### D3 不写迁移、不清理存量名单

`resetFilterItem` 只改表单内存值；用户点「仅保存配置」后才会按表单落盘。已保存的
`boss.json.expectCompanies` 在用户主动保存前不受影响。旧名单回填逻辑继续保留，供尚未
迁移的旧配置读取。

## Risks / Trade-offs

- [用户可能希望通过双击找回公司名单] → 名单在页面加载时仍会显示在输入框里；只有主动双击
  重置才会清空。公司列表模板仍可一键填入预设名单。
- [与主 spec「MUST NOT 恢复产品默认值」冲突] → 通过 delta 明确写出「期望投递公司」例外，
  归档时替换主 spec 中的该 requirement。
- [其它筛选项行为回归] → E2E 保留工作地「双击恢复加载值」的既有用例，并新增公司名单重置
  为空、且不写盘的断言。

## Migration Plan

无数据迁移。实现可整体回滚（还原 `resetFilterItem` 与 `FilterStatusDot` 的改动即可）；
回滚不影响任何已保存配置。
