## ADDED Requirements

### Requirement: 登录采集的 Playwright 默认引擎与 cookie 字段补齐

登录启动器 SHALL 默认使用 Playwright 基座完成登录采集。采集 SHALL 用 `context.cookies()` 获取 cookie（不依赖浏览器扩展）、用 `page.evaluate` 获取 localStorage。采集到的 cookie SHALL 补齐 `session` 字段（由 `expires === -1` 推导），以满足应用侧 `checkCookieListFormat`。落盘 SHALL 沿用 `writeStorageFile` 写入 `boss-cookies.json` / `boss-local-storage.json`，其格式与既有消费路径（`readStorageFile` + 向浏览器注入）兼容。凭据的组成、落盘位置与读写契约 SHALL 保持不变。

#### Scenario: 默认走 Playwright 采集登录凭据

- **WHEN** 用户经登录启动器完成一次登录
- **THEN** 系统 SHALL 用 `context.cookies()` + localStorage 采集并落盘
- **AND** 不依赖 EditThisCookie 扩展（扩展仅为 Chromium-only 便利项）

#### Scenario: 采集的 cookie 通过应用格式校验

- **WHEN** 采集到的 cookie 经 `checkCookieListFormat` 校验
- **THEN** 每条 cookie SHALL 含 `name`/`value`/`domain`/`path`/`secure`/`session`/`httpOnly`
- **AND** 校验通过（不再报「Cookie 格式无效 - 部分字段缺失」）

#### Scenario: 落盘格式与既有消费兼容

- **WHEN** 采集结果写入 `boss-cookies.json` / `boss-local-storage.json`
- **THEN** 现有 `readStorageFile` 消费路径 SHALL 能正常读取
- **AND** 向真实浏览器注入 cookie/localStorage 的既有逻辑 SHALL 正常工作
