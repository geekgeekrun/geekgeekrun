## ADDED Requirements

### Requirement: 主界面提供 Skill 安装/升级入口

桌面应用 SHALL 在主窗口左下角提供「安装/升级 AI Skill」入口。

当任意**已安装 Agent 工具**的本地 Skill 版本低于应用内置版本时，入口 SHALL 显示 NEW 标（与现有版本更新提示同级、不遮挡其它内容）。入口 SHALL NOT 在本地版本等于或高于内置版本时显示 NEW 标。

#### Scenario: 本地落后时提示

- **WHEN** 某已安装工具的技能目录中存在旧版本 Skill
- **THEN** 入口显示 NEW 标
- **AND** 点击入口打开安装/升级对话框

#### Scenario: 本地为最新

- **WHEN** 所有已安装工具的 Skill 版本都不低于内置版本
- **THEN** 入口不显示 NEW 标

### Requirement: 七种 Agent 工具的状态检测

应用 SHALL 支持 Trae、Trae CN、Qoder、Qoder CN、OpenClaw、Claude、ChatGPT 七种工具，并按固定路径表扫描各工具的数据目录与技能目录。

ChatGPT 使用 OpenAI/Codex 的用户级标准目录 `~/.agents/skills`；如果桌面版只支持在 Plugins → Skills 中上传、不读取该目录，安装结果 SHALL 附提示，MUST NOT 谎报为完全生效。

每个工具在对话框中 SHALL 呈现为以下之一：

- **已安装**：技能存在且版本不低于内置版本；
- **可升级**：技能缺失或版本低于内置版本（显示 NEW）；
- **未安装**：工具数据目录不存在，或技能目录中没有任何本产品的 Skill。

已安装与可升级项 SHALL 默认勾选且不可取消；未安装项 SHALL 默认不勾选且可勾选。

#### Scenario: 已安装项不可取消

- **WHEN** 打开对话框且某工具为已安装或可升级
- **THEN** 该项默认勾选且不允许取消

#### Scenario: 未安装项可选

- **WHEN** 某工具数据目录不存在
- **THEN** 该项默认不勾选，用户可以勾选以预先写入技能目录

### Requirement: 安装、升级与结果反馈

确认后应用 SHALL 逐个工具执行安装或升级：

- 逐文件原子写入，失败隔离，不因一个工具失败而中断其它工具；
- 已安装且已是最新时 SHALL 跳过写入并报告「已是最新」；
- 用户可以在执行中停止，停止在当前工具完成后生效；
- 结束后 SHALL 展示安装成功 / 升级成功 / 安装失败 / 升级失败分组；失败项 SHALL 给出原因；
- 确认结果 SHALL 只关闭对话框。

#### Scenario: 升级旧版本

- **WHEN** 工具为可升级状态且用户确认
- **THEN** 目标 Skill 文件被更新为内置内容
- **AND** 结果归入「升级成功」

#### Scenario: 新装

- **WHEN** 工具为未安装状态且被勾选，用户确认
- **THEN** 技能目录被创建并写入全部内置 Skill
- **AND** 结果归入「安装成功」

#### Scenario: 执行中停止

- **WHEN** 用户在进度中点击停止
- **THEN** 不再开始后续工具
- **AND** 已完成的工具结果保留，未开始的工具不记为失败

#### Scenario: 单个工具失败

- **WHEN** 某个工具目录不可写或 Trae 配置损坏
- **THEN** 该工具归入失败分组并给出原因
- **AND** 其余工具继续执行

### Requirement: Skill 版本语义

两个内置 Skill（`geekgeekrun`、`geekgeekrun-launch`）SHALL 在 frontmatter 中声明相同版本号，应用内置版本以两者为准。

本地版本 SHALL 从目标 Skill 的 frontmatter 读取；缺失或不可解析视为 `0.0.0`（可升级）。

本地版本高于内置版本时 MUST NOT 降级写入，安装时按「已是最新」跳过。

#### Scenario: 本地缺失版本

- **WHEN** 目标 Skill 存在但没有 `version`
- **THEN** 视为可升级并显示 NEW

#### Scenario: 本地版本更高

- **WHEN** 本地版本大于内置版本
- **THEN** 不显示 NEW、不覆盖写入

### Requirement: 安装边界

安装器 MUST 只写入固定路径表中的技能目录（及 Trae 的 `skill-config.json`），MUST NOT 接受来自渲染层的任意路径。

写出 Trae 配置时 SHALL 合并 `managedSkills` 并保留其它条目；配置文件损坏时 MUST NOT 覆盖，应让该工具失败并报告。

本能力 MUST NOT 修改安装程序（NSIS 仓库、安装器构建脚本、electron-builder 打包配置），也 MUST NOT 安装或修改 Agent 工具本身。

#### Scenario: 不修改安装程序

- **WHEN** 实现该能力
- **THEN** 安装包产物与安装流程保持不变
- **AND** Skill 内容随应用主进程 bundle 分发

#### Scenario: 页面只传工具 id

- **WHEN** 渲染层发起扫描或安装
- **THEN** 只能使用预定义的七个工具 id
- **AND** 路径解析全部发生在主进程

#### Scenario: ChatGPT 需要额外启用

- **WHEN** 文件已写入 `~/.agents/skills` 但 ChatGPT 桌面版需要应用内上传/启用
- **THEN** 结果中 SHALL 给出提示
- **AND** MUST NOT 把该工具报告为完全生效
