# Tasks: Agent 代劳解析简历并写入简历库

## 1. daemon 批量导入端点

- [x] 1.1 新增 `POST /api/resumes`：接收 `resumes` 数组；内容命中已有简历时复用并启用，未命中追加启用；其余历史停用保留；成功只返回元数据；整批非法不写；文件损坏 409。
- [x] 1.2 在 AppModule 注册控制器，bootstrap 注入 `config-updated` 广播。
- [x] 1.3 单测：以本次上传为准、命中已有复用、一次多份、同批去重、整批非法不写、别名/上限/损坏文件。

## 2. MCP 工具

- [x] 2.1 `DaemonClient.importResumes` + `import_resumes` 写类工具（需 `--write`），参数 `resumes: [{ content, alias?, enabled? }]`。
- [x] 2.2 更新写权限清单、契约测试、入口工具清单（7 只读 + 7 写类）与 README。

## 3. Skill

- [x] 3.1 `skills/geekgeekrun/SKILL.md` 增加「由 Agent 解析用户提供的简历」：分别解析、一次 `import_resumes`、命中已有直接启用、历史停用、再设 `jobFilterUseResume`；不读取/复述简历正文与联系方式；旧版无工具时引导应用内导入。
- [x] 3.2 重新生成 `bundled-content.mjs`。

## 4. 验收

- [x] 4.1 相关单测、`openspec validate --strict`、typecheck 棘轮通过。
  - 全量单测 248 个文件 / 2604 条通过；`openspec validate agent-resume-ingestion --strict`、`pnpm verify`、typecheck 棘轮 94/94 通过。
