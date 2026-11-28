## ADDED Requirements

### Requirement: 全局设置入口

桌面应用 SHALL 在「全局设置」分组提供「Skill 安装管理」入口，并 MUST NOT 在主窗口左下角保留同名入口。

当任意**已安装 Agent 工具**的 Skill 版本低于应用内置版本时，该入口 SHALL 显示 NEW 标。

#### Scenario: 从全局设置打开

- **WHEN** 用户点击「全局设置 → Skill 安装管理」
- **THEN** 打开 Skill 管理对话框

#### Scenario: 本地落后时提示

- **WHEN** 某已安装工具存在可升级的 Skill
- **THEN** 「Skill 安装管理」入口显示 NEW 标

#### Scenario: 左下角不再有入口

- **WHEN** 主窗口左下方渲染版本与反馈链接
- **THEN** MUST NOT 出现 Skill 安装/升级入口

### Requirement: 七种 Agent 工具的状态检测

应用 SHALL 支持 Trae、Trae CN、Qoder、Qoder CN、OpenClaw、Claude、ChatGPT 七种工具，按固定路径表读取各自 Skill 目录。

每个工具 SHALL 呈现为以下状态之一：

- **已安装**：两个 Skill 都存在且版本都不低于内置版本；
- **可升级**：至少一个 Skill 存在，且缺失或版本低于内置版本；
- **未安装**：两个 Skill 都不存在；
- **未识别**：至少一个同名 Skill 文件存在，但版本号缺失或不可解析（可能由其它应用创建）；
- **正在安装 / 正在删除**：操作进行中的临时状态。

状态 MUST 直接由 Skill 目录内容得出；MUST NOT 依赖 `~/.geekgeekrun` 或其它本地状态文件。

#### Scenario: 未识别

- **WHEN** 目标目录里存在同名 Skill，但 frontmatter 没有可解析的 version
- **THEN** 该工具状态为「未识别」

#### Scenario: 重启后状态一致

- **WHEN** 应用重启后再次打开管理对话框
- **THEN** 状态与 Skill 目录内容一致
- **AND** MUST NOT 读取任何安装记录

### Requirement: 管理表格与操作

对话框 SHALL 以表格展示：勾选、AI Agent、Skill 安装状态、操作。

行内操作 SHALL 为：

- 未安装：安装；
- 可升级：升级、删除；
- 已安装：重装、删除；
- 未识别：安装、删除（执行前确认）；
- 正在安装 / 正在删除：勾选与操作禁用，且取消勾选。

底部 SHALL 提供「一键安装/重装/升级」与「一键删除」，对勾选行批量执行。

操作过程中 MUST NOT 显示独立的进度或结果对话框；进度由行内状态表达，失败 SHALL 以提示告知并恢复行状态。

#### Scenario: 行内升级

- **WHEN** 工具为可升级，用户点击「升级」
- **THEN** 该行进入「正在安装」并取消勾选、禁用勾选与操作
- **AND** 完成后重新扫描，状态变为「已安装」

#### Scenario: 批量操作

- **WHEN** 用户勾选多个工具并点击「一键安装/重装/升级」
- **THEN** 按各自状态执行安装、升级或重装
- **AND** 任一工具失败不影响其它工具

#### Scenario: 操作中关闭

- **WHEN** 安装或删除进行中，用户关闭对话框
- **THEN** 对话框立即关闭并取消尚未开始的操作
- **AND** 重新打开时以实际 Skill 目录为准

### Requirement: 删除

删除 SHALL 移除目标工具下的两个 Skill 目录，并在 Trae / Trae CN 的 `skill-config.json` 中移除本产品的两个 `managedSkills` 条目。

配置文件中的其它条目 MUST 保留；配置文件损坏时 MUST NOT 覆盖，应让该工具删除失败并报告。

#### Scenario: 删除已安装

- **WHEN** 用户对已安装工具执行删除
- **THEN** 两个 Skill 目录被移除
- **AND** 该工具状态变为「未安装」

#### Scenario: Trae 配置保留其它条目

- **WHEN** 删除 Trae CN 的 Skill
- **THEN** `skill-config.json` 只移除本产品条目，其它 `managedSkills` 与字段保持不变

### Requirement: 未识别状态需确认

对「未识别」的工具执行安装或删除前，应用 SHALL 弹出确认，说明「检测到同名 Skill，但版本未知，可能由其它应用创建」，由用户决定是否继续。

批量操作包含未识别工具时 SHALL 汇总为一次确认。确认框 MUST 禁止点击遮罩或按 Esc 关闭。

#### Scenario: 未识别安装

- **WHEN** 用户对未识别工具点击安装
- **THEN** 先显示确认；用户取消时不写入任何文件

#### Scenario: 未识别删除

- **WHEN** 用户对未识别工具点击删除
- **THEN** 先显示确认；确认后才删除目录

### Requirement: 安装边界

安装器 MUST 只写入固定路径表中的技能目录（及 Trae 的 `skill-config.json`），MUST NOT 接受来自渲染层的任意路径。

本能力 MUST NOT 修改安装程序（NSIS 仓库、安装器构建脚本、electron-builder 打包配置），也 MUST NOT 安装或修改 Agent 工具本身。

#### Scenario: 不修改安装程序

- **WHEN** 实现该能力
- **THEN** 安装包产物与安装流程保持不变
- **AND** Skill 内容随应用主进程 bundle 分发

#### Scenario: 页面只传工具 id

- **WHEN** 渲染层发起扫描、安装或删除
- **THEN** 只能使用预定义的七个工具 id
- **AND** 路径解析全部发生在主进程
