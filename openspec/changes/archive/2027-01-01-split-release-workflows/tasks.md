## 1. 拆分发布工作流

- [x] 1.1 新增 `.github/workflows/release-bump.yml`：`name: Release Bump`、`run-name: Bump ${{ github.ref_name }}`、`push.branches: ['releasing/*']`、`concurrency: release`；单 job `bump`（`contents: write` + `actions: write`）完成 master 祖先校验、`node scripts/release-ci.mjs validate` 输出、tag 检查、按需 `release-ci.mjs bump` 并只暂存版本文件提交推送，最后 `gh workflow run release-publish.yml --ref` 触发发布。
- [x] 1.2 新增 `.github/workflows/release-publish.yml`：`name: Release Publish`、`run-name: Publish ${{ github.ref_name }}`、仅 `workflow_dispatch`、`concurrency: release`、顶层 `contents: read`；`validate` 要求 state=`bumped`；保留 `test` 矩阵、`verify`、`build_windows`/`build_macos`/`build_linux`、`publish`（`contents: write`，使用 `COMPONENT`/`VERSION`/`TAG`，删除 `releasing/${COMPONENT}-v${VERSION}`）。
- [x] 1.3 删除 `.github/workflows/release-ci.yml`，用 YAML 解析校验两个新 workflow 的 `name`/`run-name`/`on`/`jobs`/权限结构符合预期。
- [x] 1.4 更新 `scripts/release-ci.mjs` 与 `scripts/release-components.mjs`、`packages/ui/scripts/steps/release-flow.mjs` 中指向旧 `release-ci` 工作流的注释/日志为 Release Bump / Release Publish（逻辑不变）。

## 2. 文档与规范

- [x] 2.1 更新 `CLAUDE.md` 发布说明为 Release Bump / Release Publish 两个 workflow，说明各自触发、权限与 `master` 引导前提。
- [x] 2.2 归档时把主 spec `openspec/specs/ui-release/spec.md` 的 Purpose 更新为两个工作流的名称。

## 3. 校验与归档

- [x] 3.1 devbox 同步并运行发布脚本相关单测（`vitest run scripts packages/ui/scripts`）通过；运行 `verify:modules`、`verify:worker-clean`、`verify:typecheck-ratchet`、`pnpm test:unit` 通过。（发布脚本 3 文件 / 63 passed；全量 288 文件 / 2967 passed / 13 skipped；静态校验与类型棘轮 92 < 93 均通过。注：期间清理了 devbox 工作区里误同步进来的嵌套 worktree 副本后重跑）
- [x] 3.2 `openspec validate split-release-workflows --strict` 通过后归档并单独提交。
