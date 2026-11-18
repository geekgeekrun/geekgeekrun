## ADDED Requirements

### Requirement: 薪酬计薪方式配置与数据页回显

自动开聊配置页的薪资区 SHALL 展示五组计薪方式，每组一个复选框与该方式对应的期望薪资范围：

- 类型 `1` 全职 - 月薪（k / 千元）或 总包（万元）：保留「薪资筛选方式」（月薪/年包）与 `expectSalaryLow` / `expectSalaryHigh`；
- 类型 `2` 兼职 - 按月计薪（元/月）：`expectSalaryMonthYuanLow` / `expectSalaryMonthYuanHigh`；
- 类型 `3` 兼职 - 按周计薪（元/周）：`expectSalaryWeekYuanLow` / `expectSalaryWeekYuanHigh`；
- 类型 `4` 实习 / 兼职 - 按日计薪（元/天）：`expectSalaryDayYuanLow` / `expectSalaryDayYuanHigh`；
- 类型 `5` 兼职 - 按小时计薪（元/时）：`expectSalaryHourYuanLow` / `expectSalaryHourYuanHigh`。

复选框 SHALL 绑定 `expectSalaryTypeList`；默认 MUST 勾选类型 `1`。取消勾选某组时，该组的范围输入 MUST 置灰且不参与运行，但已填数值 MUST 保留，重新勾选后回显。类型 `1` 的「薪资筛选方式」在其复选框未勾选时 MUST 一并置灰。

薪资区五组内容 SHALL 限制在约 `400px` 宽。类型 `1` 的「薪资筛选方式」MUST 独占一行、位于复选框下方且铺满该行，并位于两个范围输入框之前；范围输入框 SHALL 使用「不限」作为占位，中间以 `-` 分隔并等分剩余宽度。类型 `1` 的范围后缀单位 SHALL 显示「千元」或「万元」，MUST NOT 只显示 `k`/`W`。

类型 `1` 选择年包且填写范围时，「薪资范围满足以下条件的职位将会被匹配」及其换算表 MUST 紧跟在类型 `1` 的薪资输入框下方；类型 `1` 未勾选时 MUST 隐藏。换算表 SHALL 以正常字号渲染，MUST NOT 因位于 `el-checkbox-group` 内而继承 `font-size: 0` 导致文字与行高塌陷；表格 SHALL 等分可用宽度，MUST NOT 被压成 0 宽。

表单校验 MUST 要求 `expectSalaryTypeList` 至少包含一项：一个都不勾选时 MUST 在保存或开始运行前报错并阻止继续，MUST NOT 静默保存或运行。薪资区 MUST NOT 再显示「仅支持按月计算薪资的职位；非按月计算薪资职位（例如兼职职位、实习职位）将直接跳过」与「暂不支持按日计算薪资的实习类职位」两处文案。

工作经验下拉中的「在校生」MUST 可选；加载配置时 MUST NOT 自动删除该项。

AI 匹配模式下，这五组配置 SHALL 只作为 Prompt 素材（用于生成 Prompt），MUST NOT 在本地按类型或范围拦截职位；切回字符串/正则模式后恢复本地类型门槛与范围比较。

岗位库、开聊记录、不合适记录与职位快照的薪资列 SHALL 按 `salaryType` 回显：类型 `1` 输出 `xx-xxK` 或 `xx-xxK·N薪`；类型 `2`-`5` 输出 `xx-xx元/<单位>`；类型未知时 MUST 优先显示原始 `salaryDesc`，MUST NOT 一律追加 `k`。

#### Scenario: 默认只勾选全职

- **WHEN** 用户首次打开配置页或旧配置没有 `expectSalaryTypeList`
- **THEN** 薪资区 MUST 勾选类型 `1`，类型 `2`-`5` MUST 未勾选

#### Scenario: 取消勾选后置灰但保留数值

- **WHEN** 用户为类型 `4` 填写 `1000-1200元/天` 后取消勾选该组
- **THEN** 该组输入 MUST 置灰
- **AND** 数值 MUST 保留；重新勾选后 MUST 原样回显

#### Scenario: 类型 1 的筛选方式与单位展示

- **WHEN** 用户查看类型 `1` 组
- **THEN** 「薪资筛选方式」MUST 在复选框下方独占一行
- **AND** 两个范围输入框 MUST 在下一行，占位为「不限」，中间以 `-` 分隔
- **AND** 后缀单位 MUST 显示「千元」或「万元」

#### Scenario: 年包换算表紧随月薪输入框

- **WHEN** 用户勾选类型 `1`、选择总包并填写范围
- **THEN** 换算表 MUST 出现在类型 `1` 的输入框下方
- **AND** MUST NOT 出现在五组计薪方式之外或其它类型组下
- **AND** 表头与数据行 MUST 可见，宽度/行高不得塌陷
- **WHEN** 用户取消勾选类型 `1`
- **THEN** 换算表 MUST 隐藏

#### Scenario: 一个都不勾选无法继续

- **WHEN** 用户取消全部五组计薪方式后点击保存或开始运行
- **THEN** 表单 MUST 显示校验错误并阻止继续
- **AND** MUST NOT 写入配置或启动任务

#### Scenario: 五组同时勾选

- **WHEN** 用户勾选类型 `1`-`5` 并分别填写范围
- **THEN** 保存后的配置 MUST 同时包含五组范围，运行时 MUST 按各自类型比较

#### Scenario: 在校生可选

- **WHEN** 用户展开工作经验下拉
- **THEN** 「在校生」MUST 不再置灰，MUST 可被选中并保存

#### Scenario: 配置页月薪切总包按 12 个月换算

- **WHEN** 类型 `1` 填写 `20-35K` 并把筛选方式切到总包
- **THEN** 两个输入框 MUST 显示 `24` 与 `42`（万元/年）

#### Scenario: 元/月、元/周、元/时数据页回显

- **WHEN** 岗位库、开聊记录、不合适记录、职位快照或薪资历史中的薪资类型为 `2`/`3`/`5`
- **THEN** MUST 按 `元/月`、`元/周`、`元/时` 回显，MUST NOT 追加 `k`

#### Scenario: 类型 2/3/5 范围输入占位

- **WHEN** 用户查看元/月、元/周、元/时范围输入
- **THEN** 两个输入框的占位 MUST 为「不限」

#### Scenario: 日薪职位在岗位库按日薪回显

- **WHEN** 岗位库中某职位 `salaryType=4`、`salaryLow=1000`、`salaryHigh=1200`
- **THEN** 薪资列 MUST 显示 `1000-1200元/天`，MUST NOT 显示 `1000-1200k`

#### Scenario: AI 模式不本地拦截薪资

- **WHEN** 用户切到 AI 匹配模式，且只勾选类型 `1`
- **THEN** 日薪或面议职位 MUST 仍被送给模型
- **AND** MUST NOT 因本地类型门槛被跳过

#### Scenario: 无法解析的薪酬显示原文

- **WHEN** 某职位 `salaryType` 为空且 `salaryDesc='面议'`
- **THEN** 薪资列 MUST 显示 `面议`
