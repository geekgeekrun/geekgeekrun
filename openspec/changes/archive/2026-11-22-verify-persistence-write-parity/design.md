## Context

直连写入实现已在 `sqlite-plugin-via-daemon-endpoints` 中迁到 daemon 端点；旧的 sqlite-plugin 直写代码没有保留，无法直接跑「旧实现 vs 新实现」的对照。当前能重复验证的是：给定同一组 hook payload，端点写入后的表行数与字段是否符合预期。

## Goals / Non-Goals

**Goals:**
- 用固定 fixture 锁定写入端点的行数、关键字段、去重与 ChangeLog 行为。
- 给真实 BOSS 运行一份可执行的计数对照清单。

**Non-Goals:**
- 不恢复旧直写实现，也不要求重跑迁移前代码。
- 不把真实 BOSS 运行纳入自动化测试。
- 不修改写入语义或 schema。

## Decisions

### D1：fixture 回放，而不是复活旧实现

把典型 payload（职位详情、开聊、标记、消息、LLM 用量、招聘状态）固化到 fixture，经真实 daemon 端点写入隔离数据库，再按基线 JSON 断言。旧实现已删除，复活它只会增加一份长期维护的重复代码。

备选：在 git worktree 中 checkout 迁移前提交跑对照——一次性成本高、无法进入 CI，且旧代码依赖已删除的包。

### D2：基线按表与字段声明

基线 JSON 至少记录：每张表期望行数、关键业务字段（如 `salaryLow`/`salaryHigh`/`markReason`/`jobSource`）、ChangeLog 是否新增、重复写入是否幂等。断言失败时输出表名与差异字段，便于定位。

### D3：真实运行清单只做人工验收

自动开聊/已读不回是 BOSS 依赖流程，按项目约定不纳入 E2E。清单提供运行前后计数 SQL、应记录条数的计算方式（成功开聊数、标记数、消息数）与判定规则；由人工在真实运行后填写并归档。

## Risks / Trade-offs

- **[fixture 覆盖不到所有分支]** → 先覆盖主路径与已知易错分支（薪资字段、去重、ChangeLog）；真实运行清单补足。
- **[基线随业务字段漂移]** → 基线文件与实体字段一起评审；字段变化时更新基线，不静默放宽断言。
- **[真实运行计数受 BOSS 行为影响]** → 清单只要求「条数与任务实际动作数一致」，不要求固定绝对值。

## Migration Plan

无产品迁移。先落 fixture 与基线，再接脚本/测试，最后写真实运行清单；全部为新增文件。

## Open Questions

（无）
