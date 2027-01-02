## 1. 修改 publish 行为

- [ ] 1.1 在 `release-publish.yml` 的 `Publish release` 步骤中，将 `gh release create` 改为创建 prerelease（加 `--prerelease`）。
- [ ] 1.2 移除已有 Release 分支中的 `gh release edit "$TAG" --prerelease=false --draft=false`，重跑只 `gh release upload --clobber`，保持已有 Release 的 prerelease 状态不变。
- [ ] 1.3 更新 `release-publish.yml` 顶部注释中「发布正式 Release」的描述为 prerelease + 人工晋级。

## 2. 文档与规范

- [ ] 2.1 更新 `CLAUDE.md` 发布说明：Release Publish 创建 prerelease，人工在 GitHub 页面改为正式 Release 后更新器可见。
- [ ] 2.2 归档时更新主 spec `openspec/specs/ui-release/spec.md` 的 Purpose 为 prerelease + 人工晋级表述。

## 3. 校验与归档

- [ ] 3.1 YAML 解析校验 `release-publish.yml` 的 publish 步骤包含 `--prerelease` 且不再有 `gh release edit`；`openspec validate publish-as-prerelease --strict` 通过。
- [ ] 3.2 归档变更（`openspec archive publish-as-prerelease --yes`）并单独提交。
