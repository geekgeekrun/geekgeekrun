## MODIFIED Requirements

### Requirement: 共享配置退役时的一次性合并迁移

当 `boss.json` 存在 `fieldsForUseCommonConfig` 且其中至少一个字段组为真时，系统 SHALL 通过两条显式路径完成一次性合并迁移；`runtime-file-utils.mjs` 在 import 加载期 MUST NOT 自动迁移：

- **UI 路径**：`fetch-config-file-content` 返回配置前，SHALL 按开关把共享值解析进返回的 `boss.json` 与 `target-company-list.json`（只读回填，MUST NOT 写盘）；主配置页保存时 SHALL 携带“完成迁移”标记，主进程保存处理器收到标记后 MUST 删除 `boss.json.fieldsForUseCommonConfig`，并由表单中已回填的值写入 `boss.json` 与 `target-company-list.json`。
- **脚本路径**：自动开聊 worker 与已读不回催单 worker 在读取任何配置之前 SHALL 调用迁移函数；没有开关时是 no-op，有开关时按下列规则合并并删除开关。

字段组合并规则：

- `city` 为真：把共享配置的 `expectCityList` 写入 `boss.json.expectCityList`；
- `salary` 为真：把共享配置的 `expectSalaryCalculateWay` / `expectSalaryLow` / `expectSalaryHigh` 写入 `boss.json` 同名字段；
- `jobDetail` 为真：把共享配置的 `jobDetailRegExpMatchLogic` / `expectJobNameRegExpStr` / `expectJobTypeRegExpStr` / `expectJobDescRegExpStr` 写入 `boss.json` 同名字段；
- `blockCompanyNameRegExpStr` 为真：把共享配置的同名字段写入 `boss.json`；
- `expectCompanies` 为真：把共享配置的 `expectCompanies` 字符串数组写入 `target-company-list.json`。

脚本路径的迁移 MUST 先写 `target-company-list.json`、后写 `boss.json`，并在后一步移除 `boss.json.fieldsForUseCommonConfig`；未勾选的字段组 MUST 保持原值。共享文件缺失或无法解析时，系统 MUST NOT 编造或清空任何私有配置值，只移除开关。迁移 MUST 幂等：没有该开关时再次调用 MUST 不做任何写入。共享配置文件本身 MUST NOT 被删除。

#### Scenario: UI 回填共享值但不写盘

- **WHEN** `boss.json` 仍含 `fieldsForUseCommonConfig`，用户打开主配置页
- **THEN** `fetch-config-file-content` 返回的 `boss.json` / `target-company-list.json` SHALL 是已应用共享值的有效值
- **AND** 磁盘上的 `boss.json` 与 `target-company-list.json` MUST 保持原样，开关仍然存在

#### Scenario: UI 保存完成迁移

- **WHEN** 用户在主配置页点击保存，且页面加载时检测到遗留开关
- **THEN** 保存处理器 SHALL 写入表单中已回填的筛选值，并移除 `boss.json.fieldsForUseCommonConfig`
- **AND** 期望公司名单 SHALL 写入 `target-company-list.json`

#### Scenario: UI 只打开不保存

- **WHEN** 用户打开主配置页后关闭，没有点击保存
- **THEN** 系统 MUST NOT 改写 `boss.json` 或 `target-company-list.json`
- **AND** 开关保留，等待下一次 UI 保存或 worker 启动迁移

#### Scenario: worker 启动时迁移

- **WHEN** 自动开聊或已读不回催单 worker 启动，且 `boss.json` 存在遗留开关
- **THEN** worker MUST 在读取配置之前完成合并并移除开关
- **AND** 后续读取 MUST 只看到合并后的私有配置

#### Scenario: 模块加载不再自动迁移

- **WHEN** 任一进程 import `runtime-file-utils.mjs`，且 `boss.json` 存在遗留开关
- **THEN** 模块加载 MUST NOT 改写任何配置文件
- **AND** 迁移只由 UI 保存或 worker 启动显式触发

#### Scenario: 全部字段组勾选时完整合并

- **WHEN** `fieldsForUseCommonConfig` 的 `city`、`salary`、`jobDetail`、`blockCompanyNameRegExpStr`、`expectCompanies` 均为真
- **THEN** 共享配置中的城市、薪资、三正则与匹配逻辑、屏蔽公司正则被写入 `boss.json`
- **AND** 共享配置的期望公司数组被写入 `target-company-list.json`
- **AND** `boss.json.fieldsForUseCommonConfig` 被移除

#### Scenario: 只勾选部分字段组

- **WHEN** 仅 `salary` 与 `expectCompanies` 为真
- **THEN** 只合并薪资字段与公司名单；城市、职位详情正则、屏蔽公司正则保持 `boss.json` 原值

#### Scenario: 没有开关或全部为假

- **WHEN** `boss.json` 没有 `fieldsForUseCommonConfig`，或其所有字段组均为假
- **THEN** 系统不合并任何共享值；仅移除可能存在的空开关对象

#### Scenario: 共享文件缺失或损坏

- **WHEN** `fieldsForUseCommonConfig` 有真值，但 `common-job-condition-config.json` 不存在或不是合法 JSON
- **THEN** 系统不修改 `boss.json` 与 `target-company-list.json` 中的任何业务字段
- **AND** 迁移仍移除 `fieldsForUseCommonConfig`，且不因读取失败中断进程启动

#### Scenario: 重复加载保持幂等

- **WHEN** 同一运行时目录在迁移完成后再次调用迁移函数
- **THEN** 系统不再写 `boss.json` 或 `target-company-list.json`，文件内容保持不变

#### Scenario: 迁移后运行期只读私有配置

- **WHEN** 迁移完成且磁盘上仍保留 `common-job-condition-config.json`，自动开聊或催单流程启动
- **THEN** 两者 MUST 只从 `boss.json` 与 `target-company-list.json` 读取筛选字段
- **AND** MUST NOT 读取或引用 `common-job-condition-config.json`
