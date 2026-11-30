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

## 4. 无有效简历时的降级

- [x] 4.1 AI 匹配勾选使用简历但没有有效启用简历时，不再终止任务；继续运行但 LLM 投影不包含简历；`jobFilterUseResume` 不改写。
- [x] 4.2 `formatResumesForLlm` 只输出启用且有效的简历（第一条工作经历公司名 + 第一条项目经历项目名）；补单测。
- [x] 4.3 Skill 更新为「告诉用户本次不使用简历，继续开聊」，不再写“预检终止”。
- [x] 4.4 界面「继续运行，但不使用简历进行匹配」保留勾选、不把配置写成 false；下次仍无有效简历时提示再次出现。E2E 已更新并通过。

## 5. 验收

- [x] 5.1 相关单测、`openspec validate --strict`、typecheck 棘轮通过。
  - 2026-12-01 在 devbox（`C:\work\geekgeekrun-startup-state`，同步自 `claude/cool-solomon-34ffc7`）实测：`pnpm test:unit` 2665 通过 / 11 跳过 / 0 失败；`openspec validate --changes --strict` 5 项全过；`pnpm verify:typecheck-ratchet` 94 = 基线 94、语法错误 0。另附 `pnpm verify`、`pnpm test:coverage`（行 85.84%）、`pnpm --filter geekgeekrun-ui build` 均通过。
