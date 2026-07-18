## Why

项目已有 11 个 package 的成熟实现，但 OpenSpec 的 `specs/` 尚为空——后续任何变更都缺少可 diff 的行为基准。本变更把项目「截至 commit `5921a97` 的现状」沉淀为一组正式 capability specs，作为规范驱动开发的起点。现状已在 `reference-deepwiki-5921a97.md`（本变更夹内）（6263 行）中完整梳理，本变更负责将其提炼为 requirement 化的 specs。

本变更**只记录既有行为、不改动任何运行代码**，是一次纯基线沉淀。

## What Changes

- 基于 `reference-deepwiki-5921a97.md`（本变更夹内），将系统现有行为提炼为 10 个新 capability 的 `spec.md`（requirement + scenario 格式）。
- 每份 spec 只描述「系统当前是怎样的」，不引入新需求、不写 commit 号（溯源信息仅记录在本 proposal）。
- 不修改 `packages/**` 任何源码；不改依赖、配置模板或数据库结构。

## Capabilities

### New Capabilities
- `auto-chat-core`: 自动开聊核心——职位来源归一化、筛选条件组合与遍历、职位六维匹配、标记不合适的三级策略、开聊触发、sage time 休整期节流（deepwiki §3–§4）
- `read-no-reply-reminder`: 已读不回自动复聊——聊天列表遍历、已读不回判定、跟进时限/间隔节流、表情 vs LLM 回退的复聊内容生成（deepwiki §5）
- `session-login`: 会话管理与登录鉴权——Cookie/localStorage 凭据存储与校验、登录助手窗口与预加载扩展、失效检测与处理、凭据注入真实浏览器（deepwiki §6）
- `browser-automation`: 浏览器自动化与反检测——puppeteer-extra 插件栈（stealth/anonymize-ua/laodeng）、initPuppeteer 装配、页面级工具、Chrome 查找与下载（deepwiki §7）
- `llm-integration`: LLM 集成——请求封装、多模型加权回退、用量日志落盘、配置与模拟测试窗口（deepwiki §8.1–§8.3, §8.6）
- `dingtalk-notification`: 钉钉群机器人通知插件——关键事件推送（deepwiki §8.4, §8.7）
- `configuration`: 配置系统——`~/.geekgeekrun/` 运行时目录布局、首次初始化、配置/存储文件读写、字段语义（deepwiki §9）
- `data-persistence`: 数据持久化（sqlite-plugin）——TypeORM DataSource、实体与表结构、变更日志（ChangeLog）、视图实体、迁移演进（deepwiki §10）
- `process-management`: 进程管理与 IPC——daemon/worker 模型、worker 生命周期与自动重启、竞态防护、IPC 协议、退出码与重启策略（deepwiki §2.3–§2.5, §11）
- `desktop-app`: Electron 桌面应用——主进程窗口与菜单、自动更新、辅助窗口、渲染进程（Vue 3 + Pinia）路由与页面（deepwiki §12–§13）

### Modified Capabilities
（无——`openspec/specs/` 当前为空，本变更全部为新建 capability。）

## Impact

- **新增**：`openspec/specs/<capability>/spec.md` ×10（纯文档）。
- **不影响**：`packages/**` 源码、依赖、配置模板、数据库结构——零运行时改动。
- **溯源**：基线对应 commit `5921a97`；内容来源 `reference-deepwiki-5921a97.md`（本变更夹内）。
- **后续**：归档（`/opsx:archive`）时这些 delta specs 将同步进 `openspec/specs/`，成为后续变更的 diff 基准。
