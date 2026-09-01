## MODIFIED Requirements

### Requirement: 持久化写入端点

守护进程 SHALL 在 `/api/records/` 下提供 8 个写入端点，覆盖 sqlite-plugin 全部 8 类 hook 落库行为。每个端点 MUST 接受 JSON 格式的写入载荷并返回写入结果的摘要（如 upsert 的实体 id）。全部写入端点 SHALL 与读取端点共享同一套鉴权规则：bearer token + Origin/Host 校验。

端点列表：

| 方法 | 路径 | 对应的 sqlite-plugin 写入函数 |
|------|------|-----------------------------|
| POST | `/api/records/job-info` | `saveJobInfoFromRecommendPage`（BossInfo + CompanyInfo + JobInfo + 三份 ChangeLog） |
| POST | `/api/records/chat-startup` | `saveChatStartupRecord` |
| POST | `/api/records/mark-not-suit` | `saveMarkAsNotSuitRecord` |
| POST | `/api/records/boss-active` | `saveBossActiveStatusRecord` |
| POST | `/api/records/user-info` | `saveUserInfo`（upsert UserInfo） |
| POST | `/api/records/job-hire-status` | `saveJobHireStatusRecord` |
| POST | `/api/records/chat-message` | `saveChatMessage` |
| POST | `/api/records/llm-usage` | `saveLlmUsage` |

每个端点的请求体 SHALL 包含：
- **workerId**（必需）：发起写入的 worker 标识，用于守护进程归属追踪
- **taskId**（可选）：关联的任务 id，若可确定
- **data**（必需）：实际要写入的业务数据，结构与对应的实体一致

端点 MUST 执行写入时的数据比对逻辑（ChangeLog 去重、关键字段比对），这些逻辑此前在 sqlite-plugin 里实现，现在迁入守护进程的 service 层。

#### Scenario: job-info 端点完整写入 + ChangeLog 比对

- **WHEN** 收到 `POST /api/records/job-info`，请求体包含 `encryptBossId`、`brandName`、`encryptCompanyId`、`companyName`、`encryptJobId`、`jobTitle` 等字段
- **THEN** 守护进程 SHALL 依次 upsert BossInfo、CompanyInfo、JobInfo 主记录，并按 ChangeLog 比对规则决定是否追加 BossInfoChangeLog、CompanyInfoChangeLog、JobInfoChangeLog 行

#### Scenario: chat-startup 端点写入关联 runRecordId

- **WHEN** 收到 `POST /api/records/chat-startup`，请求体包含 `runRecordId` 与开聊上下文
- **THEN** 守护进程 SHALL 把 `runRecordId` 写入 `chat_startup_log.auto_start_chat_run_record_id` 列

#### Scenario: 写入端点拒绝伪造身份

- **WHEN** 一个已通过鉴权的客户端尝试以不属于自己的 `workerId` 发起写入
- **THEN** 守护进程 SHALL 校验 workerId 是否属于当前会话，不属于时返回 403

#### Scenario: 写入端点的数据比对沿用既有逻辑

- **WHEN** 某实体的关键字段比对函数判定"未变更"
- **THEN** 守护进程 SHALL 跳过该实体的 ChangeLog 追加，但 MUST 仍 upsert 一次刷新快照表主记录
