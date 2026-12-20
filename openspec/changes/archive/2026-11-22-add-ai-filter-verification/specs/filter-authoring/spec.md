## ADDED Requirements

### Requirement: AI 职位筛选的预览验证

当「测试筛选条件」的筛选方式为 AI 匹配时，mock 预览 SHALL 允许用户勾选单个职位、全选当前列表或清空选择，并对所选职位批量执行 AI 评估；入口 SHALL 位于预览窗口左下角的可折叠浮窗，MUST NOT 遮挡列表上方的操作；正则模式 MUST NOT 展示这些入口。

验证 MUST 复用与自动开聊相同的两阶段判定口径：先做列表粗筛，列表通过的职位再进入详情复核；MUST NOT 使用另一套筛选逻辑，也 MUST NOT 依赖预置职位数据。

每个职位的验证结果 SHALL 至少区分：通过、不通过、信息不足、待AI评估、AI正在评估、AI评估结果来自缓存；不通过时 SHALL 给出原因类别，通过或不通过时 SHOULD 给出匹配度与一句见解；详情面板 SHALL 展示完整理由。AI 验证 MUST NOT 写入开聊/标记等业务记录、启动真实浏览器开聊或标记 BOSS。

#### Scenario: AI 模式下显示多选与批量入口

- **WHEN** 当前筛选方式为 AI 匹配且 mock 预览已打开
- **THEN** 每张职位卡片 SHALL 显示可勾选的复选框
- **AND** 左下角浮窗 SHALL 显示已选数量、全选当前列表、清空选择与「AI 评估所选」入口

#### Scenario: 正则模式不显示 AI 验证入口

- **WHEN** 当前筛选方式为字符串/正则匹配
- **THEN** 预览 MUST NOT 显示 AI 验证的多选与批量入口
- **AND** 原有筛选结果标签保持不变

#### Scenario: 列表通过后进入详情复核

- **WHEN** 用户对所选职位发起完整验证，且某职位在列表阶段判定为通过
- **THEN** 系统 SHALL 继续对该职位执行详情阶段判定
- **AND** 只有详情阶段也通过才在卡片上显示「通过」

#### Scenario: 列表不通过不进入详情

- **WHEN** 某职位在列表阶段判定为不通过
- **THEN** 系统 MUST NOT 再为该职位发起详情判定
- **AND** 卡片 SHALL 显示不通过及原因类别

#### Scenario: 信息不足显示为待补充

- **WHEN** 列表或详情阶段无法形成明确判断
- **THEN** 该职位 SHALL 显示为「信息不足」
- **AND** 系统 MUST NOT 把它显示为通过或不通过

#### Scenario: 缺少可用模型时拒绝评估

- **WHEN** 用户发起 AI 评估但没有可用的模型配置
- **THEN** 系统 MUST NOT 发起模型请求
- **AND** SHALL 提示用户先完成大语言模型配置

#### Scenario: 评估前确认消耗

- **WHEN** 用户发起 AI 评估
- **THEN** 系统 SHALL 先展示确认信息，至少包含本次会消耗模型额度、缓存命中数量与预计新增的模型调用数量
- **AND** 只有用户确认后才 SHALL 发起模型请求

#### Scenario: 评估保持只读

- **WHEN** 一次 AI 评估完成
- **THEN** 系统 MUST NOT 新增开聊记录或不合适标记记录
- **AND** MUST NOT 启动真实浏览器开聊或向 BOSS 发送任何请求

### Requirement: AI 验证结果缓存与失效

系统 SHALL 以「验证阶段、筛选提示词判定口径版本、模型、筛选 Prompt 与职位可见字段」的内容哈希缓存每个职位的验证结果。内容完全相同时再次验证 MUST 命中缓存且不再请求模型。筛选 Prompt、模型、职位字段或筛选判定口径任一发生变化时，旧结果 MUST NOT 继续作为有效结论展示，界面 SHALL 回到待AI评估状态并说明需要重新评估。

预览页 SHALL 提供「使用缓存结果」开关，默认勾选。取消勾选时，系统 MUST NOT 读取缓存结果，SHALL 对全部目标职位重新请求模型；新结果 SHALL 回写并覆盖缓存。信息不足（unknown）的结果 SHALL 同样写入缓存；开启缓存时再次评估 SHALL 复用该结果。

缓存 SHALL 有容量上限与过期时间；达到容量上限时 SHALL 淘汰最久未被使用的结果，最近验证或命中的结果 SHALL 优先保留。缓存记录缺失、内容损坏或读取失败 MUST 按未命中处理，MUST NOT 阻止用户重新评估。

#### Scenario: 相同内容命中缓存

- **WHEN** 用户对同一职位、同一 Prompt、同一模型再次验证
- **THEN** 系统 SHALL 直接使用已有结果
- **AND** MUST NOT 为该职位再次发起模型请求
- **AND** 结果 SHALL 标注「AI评估结果来自缓存」

#### Scenario: 默认使用缓存结果

- **WHEN** 用户发起 AI 评估且「使用缓存结果」保持勾选
- **THEN** 命中缓存的职位 SHALL 直接使用缓存结果
- **AND** 系统 MUST NOT 为这些职位请求模型

#### Scenario: 取消使用缓存结果后全部重新评估

- **WHEN** 用户取消勾选「使用缓存结果」并发起评估
- **THEN** 系统 MUST NOT 读取缓存结果
- **AND** 所有目标职位 SHALL 重新请求模型
- **AND** 新结果 SHALL 回写并覆盖缓存

#### Scenario: 未使用缓存时不直接展示旧结论

- **WHEN** 用户取消使用缓存结果，且某职位已有旧缓存结果
- **THEN** 在新结果返回前，该职位 SHALL 显示「AI正在评估」
- **AND** 系统 MUST NOT 直接展示旧缓存结论

#### Scenario: 信息不足也会缓存

- **WHEN** 模型对某职位返回信息不足
- **THEN** 系统 SHALL 把该结果写入验证缓存
- **AND** 在相同内容且开启缓存时，再次评估 SHALL 复用该结果

#### Scenario: Prompt 修改后回到待AI评估

- **WHEN** 用户修改了筛选 Prompt
- **THEN** 之前基于旧 Prompt 的验证结果 MUST NOT 再显示为有效结论
- **AND** 卡片 SHALL 回到待AI评估状态
- **AND** 用户已勾选的职位 SHALL 保留

#### Scenario: 判定口径版本变化后回到待AI评估

- **WHEN** 筛选判定口径（system 语义）更新，而筛选 Prompt、模型与职位字段都未变
- **THEN** 之前按旧口径得到的验证结果 MUST NOT 再显示为有效结论
- **AND** 卡片 SHALL 回到待AI评估状态

#### Scenario: 职位信息更新后重新验证

- **WHEN** 某职位参与判定的字段发生变化
- **THEN** 该职位的旧缓存 MUST NOT 被复用
- **AND** 再次验证 SHALL 请求模型

#### Scenario: 切换模型后重新验证

- **WHEN** 用户启用了另一个模型
- **THEN** 之前由旧模型产生的结果 MUST NOT 被复用
- **AND** 再次验证 SHALL 使用当前模型并写入新结果

#### Scenario: 缓存缺失或损坏按未命中

- **WHEN** 缓存记录缺失、无法解析或缺少必要字段
- **THEN** 系统 SHALL 把该职位当作待AI评估
- **AND** 重新评估 SHALL 正常执行

#### Scenario: 缓存达到上限时淘汰最久未使用

- **WHEN** 缓存条目数达到上限且需要写入新结果
- **THEN** 系统 SHALL 淘汰最久未被使用的结果
- **AND** 最近验证或命中的结果 SHALL 优先保留

#### Scenario: 评估中 Prompt 变化

- **WHEN** 评估任务进行中用户修改了 Prompt
- **THEN** 系统 MUST NOT 再发起后续模型请求
- **AND** 任务 SHALL 标记为已取消
- **AND** 已完成但基于旧 Prompt 的结果 MUST NOT 显示为有效结论

### Requirement: 批量评估任务的进度与取消

批量评估 SHALL 以可查看进度、可取消的异步任务执行；评估期间用户 SHALL 能继续浏览预览页与切换职位。取消后系统 MUST NOT 再发起新的模型请求，已完成的结果 SHOULD 保留。模型请求在重试后仍失败时，任务 SHALL 明确标记失败并提示原因，MUST NOT 静默当作通过。

#### Scenario: 评估过程中显示进度

- **WHEN** 批量评估任务正在执行
- **THEN** 预览页 SHALL 显示任务仍在进行及已完成数量
- **AND** 用户可以继续滚动列表与查看职位详情

#### Scenario: 用户取消任务

- **WHEN** 用户取消正在执行的批量评估
- **THEN** 系统 MUST NOT 再发起新的模型请求
- **AND** 已完成职位的判定结果 SHALL 保留展示

#### Scenario: 重复提交合并

- **WHEN** 相同 Prompt、相同「使用缓存结果」开关下用户对同一批职位重复点击评估且任务仍在执行
- **THEN** 系统 SHALL 复用正在执行的任务
- **AND** MUST NOT 为同一职位并行发起两套模型请求

#### Scenario: 模型请求失败

- **WHEN** 某职位在首次请求及重试后仍失败
- **THEN** 任务 SHALL 标记失败并展示原因
- **AND** 该职位 MUST NOT 显示为通过

### Requirement: 预览页 AI 文案使用「评估」

预览页面向用户的 AI 判定文案 SHALL 使用「评估」：待AI评估、AI正在评估、AI评估结果来自缓存、待详情评估、详情评估中、开始评估。接口路径 `/mock/ai-filter-verification`、缓存表 `ai_filter_verification_cache`、类名与脚本名 SHOULD 保持 `verification` / `verify`，不随文案改名。

#### Scenario: 状态文案使用评估

- **WHEN** 预览页展示 AI 判定状态、按钮或确认弹窗
- **THEN** 面向用户的文案 SHALL 使用「评估」
- **AND** MUST NOT 使用「验证」作为面向用户的同义词

#### Scenario: 内部标识不随文案改名

- **WHEN** 查看接口路径、缓存表名或验证脚本名
- **THEN** 它们 SHALL 保持 `ai-filter-verification` / `ai_filter_verification_cache` / `verify-*`
