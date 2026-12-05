## Context

已实现的第一版（底部入口 + 选择/进度/结果三段式）与本仓库「全局设置」的入口习惯不一致，也缺少删除与未识别状态的表达。实际需求是**管理页**：看到每个 Agent 的状态、逐行操作、批量操作，操作过程中行内反馈即可。

保留第一版已经验证过的底层能力：七种工具的固定路径表（后续扩展 WorkBuddy / CodeBuddy）、frontmatter 版本比较、Skill 内容经 `?raw` 随主进程 bundle、原子写、Trae 配置合并、临时目录隔离测试。

## Goals / Non-Goals

**Goals:**

- 入口统一收敛到「全局设置 → Skill 安装管理」；
- 表格展示状态并用行内操作完成安装/升级/重装/删除；
- 支持批量安装/重装/升级与批量删除；
- 未识别状态可操作，但执行前必须确认；
- 关闭对话框即取消进行中的操作；
- 不依赖任何本地状态文件，始终以 Agent 的 Skill 目录为准。

**Non-Goals:**

- 不把 Skill 打进安装器的 `extraResources`；
- 不安装/升级 Agent 工具本身；
- 不记录安装历史/时间线；
- 不处理 Skill 的远程下载。

## Decisions

### D1：入口放在「全局设置」，删除左下角入口

`GlabalConfigPart.vue` 的链接列表新增「Skill 安装管理」（与「编辑浏览器偏好」「配置大语言模型」同级），点击打开管理对话框。`MainLayout` 左下角的「安装/升级 AI Skill」与 NEW 标移除；NEW 标改到侧栏入口上（存在已安装工具的可升级状态时显示）。

### D2：状态模型

| 状态 | 判定 |
|---|---|
| 已安装 | 两个 Skill 都存在，且版本都等于内置版本 |
| 可升级 | 至少一个 Skill 存在，且缺失或版本 < 内置版本 |
| 本地版本更高（appOutdated） | 两个 Skill 都存在且带标记，但任一版本 > 内置版本（应用过旧） |
| 未安装 | 两个 Skill 都不存在 |
| 未识别 | 至少一个同名 Skill 文件存在，但在 `metadata` 中**没有 `geekgeekrun-managed: "true"` 标记**（可能由其它应用创建），或版本号缺失/不可解析 |
| 正在安装 / 正在删除 | 渲染层临时状态，只在操作进行中出现 |

优先级：未识别 > appOutdated > 可升级 > 未安装；`appOutdated` 时**不允许自动写入**，必须由用户选择。

优先级：未识别 > 可升级 > 未安装；已安装只在两个 Skill 都齐全且版本满足时成立。版本 / 路径 / raw 打包沿用第一版。

### D2c：本地比应用新时单独成状态，不自动处理

本地 Skill 版本 > 应用内置版本说明应用过旧。它不能算「已安装」（用户会以为一切正常），也不能被安装流程自动降级。新增 `appOutdated` 状态：

- 管理界面显示「本地版本更高（应用过旧）」，提供「下载新版应用」「降级覆盖」等入口；
- 启动前自检返回 `appOutdated`，由 Skill 询问用户如何处理，不写文件。

### D2b：自定义字段放 `metadata`，安装标记由安装器注入

Agent Skills 规范只认 `name` / `description` / `license` / `compatibility` / `metadata` / `allowed-tools` 六个字段；顶层自定义键在官方上传/校验时可能被剥离或拒绝。

- `author`、`version` 放进 `metadata`（string→string 映射），随 Skill 文件一起被索引/复制；
- `geekgeekrun-managed` **不出现在公开源文件**，由安装器在写入本地副本时插入 `metadata`；
- 这样从商店/仓库安装的副本不会被误判为「本程序安装」，只有本程序写过的目录才带标记。

解析器相应支持 `metadata:` 嵌套（缩进键值），并兼容旧的顶层 `version` / `geekgeekrun-managed`。

### D3：表格与操作

- 列：勾选、AI Agent、Skill 安装状态、操作。
- 复选框：多选，用于批量操作；**正在安装/正在删除的行禁用并取消勾选**。
- 表头勾选列提供全选复选框：全选、全不选、部分选中显示中间态（indeterminate）；操作进行中禁用。
- 行内操作：
  - 未安装：安装
  - 可升级：升级、删除
  - 已安装：重装、删除
  - 未识别：安装、删除（执行前弹确认）
- 底部按钮：
  - 「一键安装/重装/升级」：对勾选行按各自状态执行安装/升级/重装；若包含未识别行，先弹一次确认列出这些 Agent；
  - 「一键删除」：对勾选行删除；若包含未识别行，先弹一次确认列出这些 Agent。
- 无单独进度/结果对话框：操作开始时行状态变为「正在安装/正在删除」；完成后重新扫描并回到目标状态。
- 操作结果用 `ElMessage` toast 反馈：
  - 单条成功 → success toast（含工具名与操作名）；单条失败 → error toast（含工具名与原因）；
  - 批量全成功 → success toast 含数量；全失败 → error toast 含数量；
  - 批量部分成功 → error toast 汇总「成功 X 个，失败 Y 个」，并附第一条失败原因。
  失败后行状态由重新扫描恢复，不保留假的成功态。
- 单飞：同一时间只执行一个操作（行内或批量）；执行中其余行操作与底部按钮禁用，避免并发写同一目录。

### D4：关闭即取消

对话框的关闭按钮在操作中仍可用；关闭时向主进程发送取消信号并立即关闭。当前工具正在进行的原子写会完成，未开始的操作不再执行；重新打开时以实际目录为准（不显示"已取消"状态，不写任何记录）。

`close-on-click-modal` / `close-on-press-escape` 仍按项目硬规则禁用；允许的是显式关闭。

### D5：删除语义

- 删除两个 Skill 目录（`<skillDir>/geekgeekrun`、`<skillDir>/geekgeekrun-launch`）；
- Trae / Trae CN 同时从 `skill-config.json` 的 `managedSkills` 删除这两个条目，保留其它技能与字段；配置损坏时该项失败并保留原文件；
- 不删除 `skills/` 目录本身，也不碰用户其它 Skill；
- 删除与安装一样逐工具失败隔离。

### D6：未识别确认

执行安装或删除前，对未识别的行弹 `ElMessageBox.confirm`：说明「检测到同名 Skill，但版本未知，可能由其它应用创建」，并提供继续/取消。批量操作时把未识别行汇总为一次确认。确认框必须 `closeOnClickModal:false`、`closeOnPressEscape:false`。

### D7：不落状态文件

不向 `~/.geekgeekrun` 或任何本地文件写安装状态；扫描、安装、删除后都直接读 Agent 的 Skill 目录。应用重启后状态完全由目录内容决定。

### D8：保留第一版的底层约定

- 十九种工具固定路径表（Trae / Trae CN / Qoder / Qoder CN / OpenClaw / Claude / ChatGPT / WorkBuddy / CodeBuddy / DeepSeek Harness / Kimi / Kimi Code / 千问办公 / GLM / ZCode / MiniMax / 豆包工作 / NamiWork / AutoClaw / Cursor），渲染层只传工具 id；
- 版本来自 `SKILL.md` 的 `metadata.version`（兼容旧的顶层 `version`），缺失按未识别（不再按 0.0.0 当可升级）；
- 公开源文件保持规范干净：`author` / `version` 放在 `metadata`，不带安装标记；
- 安装器写入本地时把 `geekgeekrun-managed: "true"` 注入到 `metadata`；没有该标记的同名 Skill 一律按未识别，覆盖/删除前确认；
- Skill 内容经 `?raw` 内联，不改安装器；
- 写入原子、Trae 配置合并、失败隔离；
- 测试用 `GEEKGEEKRUN_SKILL_HOME` 隔离。

### D9：启动前自检放在应用侧，Skill 只负责调用与询问

新增两条等价入口，返回同一份报告：

- MCP 写类工具 `ensure_skill_version`（需要 `--write`，适合有 MCP 的客户端）；
- daemon `POST /api/skills/ensure`（需要锁文件 token，适合无 MCP 但有 shell 的客户端）。

报告至少包含 `appVersion`、`bundledVersion`、`latestRelease`（可空）与逐工具结果；状态为 `upToDate` / `updated` / `appOutdated` / `unmanaged` / `notInstalled` / `failed`。

自检的处理规则：

- 带 managed 标记且本地 < 内置 → 原子写入内置内容，状态 `updated`；
- 带标记且本地 == 内置 → `upToDate`；
- 带标记且本地 > 内置 → `appOutdated`，**不写文件**；
- 无标记 → `unmanaged`，不写文件；
- 单个工具失败不影响其它工具。

### D10：本地更高时由用户四选一

Skill 收到 `appOutdated` 后必须停下来询问，不自行决定：

1. **升级应用（推荐）**：展示应用版本、内置 Skill 版本、最新 Release；可代为下载安装包（先征得同意），但**不静默安装、不自动关闭正在运行的应用**；升级需要重启应用，当前 Agent 会话的 MCP 连接会断，选择后停止本次 Skill 操作；
2. **打开应用界面自行配置**：启动/聚焦 GeekGeekRun，引导到「Skill 安装管理」或配置页，后续不再由 Agent 操作；
3. **降级覆盖**：显式确认后用应用内置版本覆盖本地较新副本（需要 `allowDowngrade`）；只允许带 managed 标记的目标；当前会话仍使用已加载的较新内容，只对下一次会话生效；
4. **终止运行**：结束 Skill 流程，不启动任何任务。

实现上，自检接口用 `downgradeToolIds: string[]` 表达 allowDowngrade：默认空数组表示一律不降级；只有用户在第 3 项明确确认后，Skill 才把对应工具 id 传入。管理界面则用安装 IPC 的 `allowDowngradeIds` 表达，二者最终都收敛到 `installSkills` 的同一参数。

接口不可用（无 MCP、无 shell）时，直接走 2 或 4，不猜测版本。

### D11：管理界面同样展示 appOutdated

管理表格新增「本地版本更高（应用过旧）」状态与对应操作（下载新版应用 / 降级覆盖 / 删除），与 Skill 自检使用同一判定；避免用户只能在 Skill 运行时才发现版本方向反了。

### D12：用系统文件管理器打开Skill目录

行内新增「打开Skill目录」，实现走 Electron 的 `shell.openPath(<工具>/skills)`：Windows 交给 Explorer、macOS 交给 Finder、Linux 交给默认文件管理器，不自己拼各平台命令。

- 主进程只接受预定义的工具 id，目录由 `getToolPaths()` 推导；渲染层不能传任意路径。
- 显示条件以扫描结果里的 `skillDirExists` 为准：只要该工具下存在 `skills` 目录就显示，与本产品 Skill 是否安装无关。「正在安装」也显示——此时行数据还没重新扫描，目录可能刚创建，打开失败就如实提示，不创建目录。
- 该操作是只读的，不参与单飞/禁用：安装或删除进行中仍可打开。

## Risks / Trade-offs

- **[单飞导致批量操作期间其它行不可点]** → 避免并发写同一目录与扫描竞态；批量本身已经覆盖主要场景。
- **[关闭时当前工具已写入]** → 与"正常取消"一致：当前原子写完成，剩余不执行；重开扫描显示真实状态。
- **[未识别被误判为他人文件]** → 只给提示与确认，不自动覆盖；用户可选择安装或删除。
- **[版本忘记升]** → 单测断言两个 Skill 版本一致且非空。
- **[标记可被复制/伪造]** → 标记只是「是否本程序写入」的启发式，不是安全边界；未识别状态仍要求执行前确认，避免误伤。
- **[自检升级正在被其它会话使用的 Skill]** → 文件原子替换，下一次会话生效；当前会话已加载的内容不变，需如实说明。
- **[升级应用与当前会话冲突]** → 升级需重启应用，MCP 连接会断；选择升级后停止 Skill 操作，不假装还能继续。
- **[静默安装应用]** → 只下载不安装；应用/进程的关闭与安装交给用户或应用自己的更新流程。
