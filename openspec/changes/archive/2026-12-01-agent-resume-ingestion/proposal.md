# Proposal: Agent 代劳解析简历并写入简历库

## Why

用户可能在对话里直接把简历交给 Agent。Agent 本身有能力把简历解析成结构化内容，但当前简历库只有「应用内导入」（需要用户自己的大模型配置）和整份覆盖 `resumes.json` 的配置端点；MCP 没有安全的写入接口，Agent 也不能读取已有简历正文。

用户希望：Agent 成功解析后，**自动导入本次所有简历，并让当前配置里的其它简历退出匹配**；如果某份解析结果在简历库里已经存在，则直接启用已有那条，不产生重复。

## What Changes

- daemon 新增 `POST /api/resumes`：批量导入 Agent 已解析的简历（以本次上传为准）。
  - 本次简历启用；
  - 与库里已有简历内容一致的，直接启用已有条目并返回它的 id，不追加重复项；
  - 其余历史简历停用但保留（用户仍可在简历维护里手动重新启用）。
- MCP 新增写类工具 `import_resumes`，一次接收本次用户上传并分别解析出的全部简历。
- Skill 增加「由 Agent 解析用户提供的简历」流程：分别解析、一次 `import_resumes`、再打开 `jobFilterUseResume`；明确不读取 `resumes.json`、不复述联系方式。
- 勾选使用简历但没有有效简历时，不再终止任务：继续运行，只是本次不携带简历；`jobFilterUseResume` 不改写（界面「继续运行」也保留勾选），补全简历后下次自然生效，提示会再次出现。
- 补齐 daemon/MCP 单测与 Skill 内容。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `resume-library`：新增「Agent 简历导入」要求（以本次上传为准、复用已有、历史停用、元数据响应、校验与损坏保护）。

## Impact

- `packages/daemon/src/resumes/`（新增控制器）、`app.module.ts`、`index.ts` 广播装配。
- `packages/mcp-server/`：`import_resumes` 工具、client 方法、写权限清单、契约/入口测试与 README。
- `skills/geekgeekrun/SKILL.md` 与生成的 `bundled-content.mjs`。
- 不改 UI 简历维护页；不改 `resumes.json` 既有格式；不新增 `boss.json` 字段。
