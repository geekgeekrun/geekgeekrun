## MODIFIED Requirements

### Requirement: boss.json 配置版本与公司名单合并迁移

`boss.json` SHALL 使用整数 `configVersion` 标识配置结构版本，当前版本为 `1`。`configVersion` 缺失、非整数或小于 `1` 时 MUST 按 `0` 处理。

`configVersion: 1` 是「全部结构迁移已完成」的完成标记，只有同时满足以下条件时才写入：

- 公司名单已从旧 `target-company-list.json` 迁移到 `boss.json.expectCompanies`（或已确认无需迁移）；
- `fieldsForUseCommonConfig` 已处理并移除，配置中不再残留共享配置开关。

公司名单迁移步骤本身 MUST NOT 写 `configVersion`；版本号由独立的完成步骤在全部迁移处理完后写入。UI 保存与 worker 启动是两条显式路径：

- **UI 路径**：`fetch-config-file-content` 返回前，用旧 `target-company-list.json` 回填返回的 `boss.json.expectCompanies`（只读，不写盘、不改版本号）；保存处理器在写 `boss.json` 前完成公司名单迁移、应用表单值、处理共享配置标记，最后仅当没有残留开关时写入 `configVersion: 1`。
- **脚本路径**：自动开聊 worker 在读取配置前、已读不回催单 worker 在读取配置前，调用统一迁移函数完成公司名单迁移与共享配置退役合并并移除开关，全部完成后写入 `configVersion: 1`。

迁移规则：

- 旧文件为合法字符串数组时，以其内容覆盖 `boss.json.expectCompanies`；
- 旧文件缺失或损坏时，保留 `boss.json.expectCompanies` 已有值；没有则写空数组，并记录日志；
- 迁移 MUST NOT 删除、改写或重新创建 `target-company-list.json`；
- `configVersion >= 1` 时 MUST NOT 再用旧文件覆盖 `boss.json.expectCompanies`；
- 任一迁移步骤未完成（尤其 `fieldsForUseCommonConfig` 仍在）时 MUST NOT 写 `configVersion: 1`；
- 迁移与保存 MUST 幂等：重复执行不改变已迁移的值。

未来 `boss.json` 结构变化时，SHALL 递增 `configVersion` 并按版本顺序执行新增迁移步骤；只有全部步骤完成才写入目标版本。

#### Scenario: 旧配置首次迁移

- **WHEN** `boss.json` 没有 `configVersion`，没有 `fieldsForUseCommonConfig`，且 `target-company-list.json` 为 `["A 公司","B 公司"]`
- **THEN** 迁移后 `boss.json.expectCompanies` SHALL 为 `["A 公司","B 公司"]`
- **AND** `boss.json.configVersion` SHALL 为 `1`
- **AND** `target-company-list.json` MUST 保持原内容不变

#### Scenario: UI 打开时回填但不写盘

- **WHEN** `boss.json` 的 `configVersion` 小于 `1`，用户打开主配置页
- **THEN** 表单中的期望公司 SHALL 显示旧文件里的名单
- **AND** 磁盘上的 `boss.json` MUST NOT 被改写

#### Scenario: UI 保存完成迁移

- **WHEN** 用户在主配置页保存，且 `configVersion` 小于 `1`，同时没有遗留共享配置开关
- **THEN** 保存处理器 SHALL 写入 `boss.json.expectCompanies` 与 `configVersion: 1`
- **AND** MUST NOT 写 `target-company-list.json`

#### Scenario: 已迁移配置不再被旧文件覆盖

- **WHEN** `boss.json.configVersion >= 1`，且旧 `target-company-list.json` 仍存在
- **THEN** 读取与保存 MUST 使用 `boss.json.expectCompanies`
- **AND** 旧文件内容 MUST NOT 覆盖 `boss.json.expectCompanies`

#### Scenario: 旧文件缺失

- **WHEN** `boss.json` 没有 `configVersion`，没有 `fieldsForUseCommonConfig`，且 `target-company-list.json` 不存在
- **THEN** 迁移 SHALL 保留 `boss.json.expectCompanies` 已有值；没有则写空数组
- **AND** `configVersion` SHALL 写入 `1`

#### Scenario: 旧文件损坏

- **WHEN** `target-company-list.json` 存在但不是合法 JSON
- **THEN** 迁移 MUST NOT 清空 `boss.json.expectCompanies` 已有值
- **AND** 旧文件 MUST 保留在磁盘上，供人工恢复

#### Scenario: 共享配置与公司名单同时迁移

- **WHEN** 配置同时存在 `fieldsForUseCommonConfig.expectCompanies = true` 与旧的 `target-company-list.json`
- **THEN** 系统 SHALL 先按版本迁移旧文件，再用共享配置的公司名单覆盖
- **AND** 最终 `boss.json.expectCompanies` SHALL 等于共享配置的名单
- **AND** 开关移除后才写入 `configVersion: 1`

#### Scenario: 共享配置迁移未完成时不写版本号

- **WHEN** `boss.json` 仍含 `fieldsForUseCommonConfig`，用户从催单页保存（该保存不提交筛选字段、不处理开关）
- **THEN** 公司名单可以按版本迁移，但 `configVersion` MUST 保持 `0`
- **AND** 开关 MUST 保留，等待主配置页保存或 worker 启动处理

#### Scenario: worker 完成全部迁移后写版本号

- **WHEN** 自动开聊或已读不回催单 worker 启动，配置中存在旧公司名单或 `fieldsForUseCommonConfig`
- **THEN** worker SHALL 完成公司名单迁移与共享配置合并、移除开关
- **AND** 全部完成后 SHALL 写入 `configVersion: 1`

#### Scenario: 未来版本递增

- **WHEN** `boss.json` 结构在后续版本变化并需要新的迁移
- **THEN** `configVersion` SHALL 递增，迁移按版本顺序执行
- **AND** 已处于更高版本的配置 MUST NOT 被旧迁移覆盖
- **AND** 只有该版本的全部迁移步骤完成才写入新的版本号
