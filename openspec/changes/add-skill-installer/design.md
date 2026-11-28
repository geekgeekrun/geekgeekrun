## Context

两个面向成品的 Skill 在仓库根目录 `skills/`：

```
skills/geekgeekrun/SKILL.md          # Agent 操作指南（MCP 交互、启动前检查、筛选）
skills/geekgeekrun-launch/SKILL.md   # 安装/浏览器/启动/首次配置引导
```

它们会被 Agent 工具（Trae、Qoder、OpenClaw、Claude）从各自的用户级技能目录读取；目前只能手动复制，安装包里也没有它们。产品已有主窗口（`MainLayout`）、左下角版本/更新提示，以及成熟的 IPC 与 Element Plus 对话框体系。

## Goals / Non-Goals

**Goals:**

- 用户在主界面就能看到「安装/升级 AI Skill」，并知道本地是否落后；
- 七种工具一次检测、一次安装/升级，逐项反馈；
- 版本可比较：本地 Skill 落后时入口提示，对话框里标 NEW；
- 不改安装程序（NSIS 仓库/构建脚本/打包配置），不改用户已有配置的其它内容。

**Non-Goals:**

- 不把 Skill 打进安装包的 `extraResources`；
- 不为 Agent 工具安装/升级它们自己；
- 不安装 MCP server、不改 Agent 工具的其它配置；
- 不处理 Skill 内容的远程下载（内容随应用版本走）。

## Decisions

### D1：Skill 内容在构建期内联进主进程，不改安装器

主进程通过 Vite 的 `?raw` 导入仓库 `skills/geekgeekrun/SKILL.md` 与 `skills/geekgeekrun-launch/SKILL.md`，构建时成为主进程 bundle 的一部分：

- 不需要 `extraResources`、不修改 `electron-builder.yml`、不修改 NSIS；
- 单一事实来源仍是仓库 `skills/`；
- 主进程负责解析 frontmatter，渲染层只拿扫描结果，不重复打包 Skill 正文。

风险：`?raw` 从 `packages/ui` 之外导入。electron-vite 的主进程是 Rollup 构建（不是 dev server），Vitest 也走 Vite 解析，预期可解析；任务里包含一次 dev/build 实测。若失败，回退为「预构建复制到 `packages/ui/src/main/generated/skills/`，再在根内 `?raw` 导入」，仍不改安装器。

### D2：工具表与路径固定，页面只传工具 id

| id | 显示名 | 数据目录（探测是否安装） | 技能目录 |
|---|---|---|---|
| `trae` | Trae | `~/.trae` | `~/.trae/skills` |
| `trae-cn` | Trae CN | `~/.trae-cn` | `~/.trae-cn/skills` |
| `qoder` | Qoder | `~/.qoder` | `~/.qoder/skills` |
| `qoder-cn` | Qoder CN | `~/.qoder-cn` | `~/.qoder-cn/skills` |
| `openclaw` | OpenClaw | `~/.openclaw` | `~/.openclaw/skills` |
| `claude` | Claude | `~/.claude` | `~/.claude/skills` |
| `chatgpt` | ChatGPT | `~/.agents` | `~/.agents/skills` |

- 路径由主进程按固定表拼出，渲染层只传 id，杜绝任意路径写入。
- 国际版 Trae 的目录以实机为准（任务里先验证；若不成立只改这一张表）。
- ChatGPT 使用 OpenAI/Codex 的用户级标准目录 `~/.agents/skills`（与本机已有的 `~/.agents/skills` 同源）；ChatGPT 桌面版如果只支持 Plugins → Skills 上传而不读该目录，安装结果里附一条提示，不当作完全生效。
- Trae / Trae CN 需要合并 `skill-config.json` 的 `managedSkills`（值保持 `user_upload`），其它工具只写 `SKILL.md`。
- 「工具是否安装」以数据目录存在为准；未安装的工具仍可勾选（预先写入技能目录，工具下次启动即可读到）。

### D3：版本来自 SKILL.md frontmatter，两个 Skill 同版本

- 两个 `SKILL.md` 增加 `---\nversion: x.y.z\n---`；
- 应用内置版本取两者 frontmatter 的版本（单测断言两者一致）；
- 本地版本读取目标目录下每个 Skill 的 `version`；缺失或不可解析按 `0.0.0`；
- 本地 < 内置 → `outdated`（NEW 标）；两者都存在且都 ≥ 内置 → `installed`；任一缺失 → `outdated`（补装/升级）；
- 本地 > 内置（旧客户端遇到新 Skill）不降级：按 `installed` 处理，安装时跳过写入并报告「已是最新」。

### D4：一个对话框三态，避免叠层

对话框内部状态：`select → progress → result`，只用一个 `el-dialog`：

- 必须 `:close-on-click-modal="false"`、`:close-on-press-escape="false"`（项目硬规则）；
- `select`：七项复选框；`installed`/`outdated` 勾选且禁用，`outdated` 显示 NEW；未安装/未检测到的可勾选；确认在无选择或执行中禁用；
- `progress`：「正在为 X 安装/升级 (n/m)」+ 进度条 + 停止；停止在工具之间生效，当前工具的文件写入是原子的；
- `result`：按安装成功 / 升级成功 / 安装失败 / 升级失败分组；确认只关闭对话框，不重扫以外的副作用。

入口放在 `MainLayout` 左下角、`当前版本` 上方；存在任意**已安装工具**的 Skill 落后时显示 NEW 标。入口点击时重新扫描。

### D5：写入原子、失败隔离、保留未知内容

- 每个文件先写临时文件再 rename；目录按需创建；
- Trae 的 `skill-config.json` 读出后合并写回，保留其它条目；文件损坏时不覆盖，直接让该工具失败并报错；
- 只写本表内的路径；不删除目标 Skill 目录里未知的额外文件（未来 Skill 带 `references/` 时可扩展为整目录）；
- 一个工具失败不影响其余工具，最终逐项报告。
- 结果项可带 `note`（例如 ChatGPT 桌面版可能需要额外在应用内启用），与 `failed` 区分：文件写入成功但仍需用户操作时如实提示。

### D6：测试隔离用显式环境变量

Skill 目标是用户主目录，E2E 不能碰真实 `~/.trae` 等。路径根解析顺序：

1. `GEEKGEEKRUN_SKILL_HOME`（测试/便携覆盖，绝对路径）；
2. `os.homedir()`。

单元测试直接注入根目录；E2E 由 fixture 把 `GEEKGEEKRUN_SKILL_HOME` 指向临时目录，并在其中预置假的工具数据目录与旧版本 Skill 来覆盖 installed/outdated 状态。

## Risks / Trade-offs

- **[各工具目录约定变化]** → 路径集中在一张表，改动只影响扫描/安装；任务里对国际版 Trae 与 ChatGPT 桌面版各做一次实机确认。
- **[ChatGPT 桌面版不读 `~/.agents/skills`]** → 文件仍会写入（Codex 可用），结果附提示；若实测确认桌面版只认 UI 上传，则在文档里明确这一限制，不谎报完全生效。
- **[Skill 内容变更忘记升版本]** → 单测断言两个 Skill 版本一致且非空；变更 Skill 时同步升版本是任务清单的一部分。
- **[用户手动改过本地 Skill]** → 已安装项默认覆盖（勾选不可取消）符合“安装/升级”的语义；不保留备份，避免与用户改动混淆；失败时会如实报告。
- **[对话框写文件失败（权限/占用）]** → 逐工具失败，不中断；结果里给出原因。
- **[构建期 raw 导入失败]** → 见 D1 的回退方案，不改安装器。
