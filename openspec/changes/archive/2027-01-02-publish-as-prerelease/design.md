## Context

见 `proposal.md` 的 Why。当前 `release-publish.yml` 的 `Publish release` 步骤（5）逻辑：

```bash
if gh release view "$TAG" >/dev/null 2>&1; then
  gh release upload "$TAG" "${assets[@]}" --clobber
  gh release edit "$TAG" --prerelease=false --draft=false
else
  gh release create "$TAG" "${assets[@]}" --target "$head_sha" --title "$TAG" --generate-notes
fi
```

App 内更新器（`packages/ui/src/main/features/updater.ts`）只选择 `!draft && !prerelease` 的 Release，因此「prerelease → 人工改为正式」正好形成人工发布卡点。

## Goals / Non-Goals

**Goals:**

- CI `publish` 新建的 Release 一律为 `prerelease: true`，资产、tag、标题、自动生成说明保持不变。
- 重跑 publish 时只补传/覆盖资产，不触碰已有 Release 的 `prerelease` / `draft` 状态（人工晋级为正式后重跑不能被改回 prerelease，也不能自动替人晋级）。
- 规范与文档准确描述「先 prerelease，人工在 GitHub 页面手动改成正式」。

**Non-Goals:**

- 不改 Release Bump 流程、tag 规则、分支删除逻辑与更新器代码。
- 不增加自动晋级（如定时/二次确认工作流）或新 secret。
- 不改变失败时保留发布分支以便重跑的语义。

## Decisions

### D1：`gh release create` 增加 `--prerelease`

新建 Release 时使用 `--prerelease --generate-notes`，从而 `prerelease: true`。`master` 快进、tag 创建与发布分支删除逻辑保持不变（CI 仍完成「产物已上传的 prerelease 版本」；人工只需在 Release 页面把 prerelease 改为正式）。

- 备选：创建 draft，等人工发布——也需人工操作，但 draft 不显示在公开 Releases 列表，且与现有 `gh release view` 判断/资产链接语义不同；采用 prerelease 更贴近旧习惯与用户要求。

### D2：重跑时不再 `gh release edit`

现有 Release 已存在时只执行 `gh release upload "$TAG" "${assets[@]}" --clobber`，删除 `gh release edit "$TAG" --prerelease=false --draft=false`。

理由：

- 如果人工已把 Release 晋级为正式，重跑时把 `--prerelease=false` 再写一遍虽无副作用，但若将来改成别的状态会有覆盖风险；更关键的是旧逻辑会在人工尚未晋级时**自动把 prerelease 改成正式**（或保持正式），破坏「人工卡点」的意图；直接不修改状态最清晰。
- 新建时已经是 prerelease；失败重跑若 Release 由本流程创建仍是 prerelease，补传资产后继续等待人工晋级。

### D3：规范 wording 与 Purpose 同步

主 spec requirement 名称保留以兼容 OpenSpec delta 匹配（`自动快进 master、打 tag 并发布正式 Release`），正文改为「创建 prerelease GitHub Release（等待人工在 GitHub 页面改为正式）」并新增人工晋级 scenario；Purpose 与 `CLAUDE.md` 同步更新为 prerelease + 人工晋级。

## Risks / Trade-offs

- [人工忘记晋级导致客户端更新器看不到新版本] → 预期的人工卡点；Release 列表与页面会显示 prerelease 标记，需要发布者手动取消勾选。
- [重跑 publish 时 Release 已被人工晋级为正式，补传资产会直接替换正式版资产] → 行为与「重跑续完」一致；如不希望替换已晋级资产可改为失败提示，本次按原幂等语义保留 `--clobber`。
- [规范 requirement 名称仍含「正式 Release」字样但正文已是 prerelease] → 为兼容 OpenSpec MODIFIED 匹配暂不改名；以正文、scenario 和 Purpose 为准。
- [旧 Release 的标题仍为 `refs/tags/...` 等历史数据] → 本次不改历史 Release。

## Migration Plan

1. 修改 `release-publish.yml` publish 步骤与文档/规范，YAML 解析校验通过。
2. 合入 `dev` 并在下一次发布进入 `master`；新 Release 将以 prerelease 创建，验证后由人工在 GitHub 页面取消 prerelease 标记。
3. 回滚：恢复 `gh release create` 去掉 `--prerelease` 与恢复 `gh release edit` 的 workflow 提交即可回到自动正式发布。
