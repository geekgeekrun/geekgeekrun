## 1. 工具表与平台元数据

- [x] 1.1 `tools.mjs` 增加 `SkillPlatform` / `platforms`，给 `kimi`、`doubao`、`minimax` 标 `['win32','darwin']`。
- [x] 1.2 新增 `isToolSupportedOnPlatform` / `getSupportedSkillTools`，`getToolPaths` 接受平台参数。

## 2. 扫描、安装、删除、自检

- [x] 2.1 `scanSkills` / `scanTool` 按平台过滤并传平台给路径解析。
- [x] 2.2 `installSkills` / `deleteSkills` 在入口过滤不支持的工具 id。
- [x] 2.3 `ensureSkills` 把 platform 传给扫描与安装。

## 3. Cherry Studio Linux 路径

- [x] 3.1 `resolveCherryStudioPaths` 按平台返回：Windows `%APPDATA%`、macOS `~/Library/Application Support`、Linux `$XDG_CONFIG_HOME` 或 `~/.config`。

## 4. 测试

- [x] 4.1 `scanSkills` 的平台矩阵用例：win32 18、darwin 18、linux 15，Linux 不含 `kimi` / `doubao` / `minimax`。
- [x] 4.2 Cherry Studio Linux 路径用例：自定义 home 下解析到 `<home>/.config/CherryStudio/Data/Skills`。
- [x] 4.3 跑 skill-installer 相关单测与 typecheck 棘轮。

## 5. OpenSpec

- [x] 5.1 新增 delta：MODIFIED「十八种 Agent 工具的状态检测」，补平台可见性和 Linux 场景；「新增工具使用独立目录」补 Cherry Studio 三平台路径。
- [x] 5.2 `openspec validate platform-aware-skill-installer --strict` 通过。

## 6. 实机验证

- [ ] 6.1 在真实 Linux / macOS 上确认安装器只显示当前平台支持的工具，并确认 Cherry Studio 的 Linux 路径可写入、可被 Cherry Studio 读取；当前环境只有 Windows/devbox，待补。
