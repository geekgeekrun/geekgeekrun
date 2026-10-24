## 1. 规范

- [x] 1.1 delta `MODIFIED`：补充一次性界面动作的适用方式（做校验、不重试、不征询）
- [x] 1.2 新增 scenario：点击手动逛 → 执行校验；失败 → 提示结束后不再重试
- [x] 1.3 `openspec validate cover-one-shot-ui-actions-with-init-test --strict` 通过
- [x] 1.4 归档后主 spec 同步

## 2. 代码（已完成，本次只补注释）

- [x] 2.1 `launchBrowserWithInitTest` 头注释写明「重试不由本函数负责」
- [x] 2.2 `LAUNCH_BOSS_SITE` 调用处写明一次性动作的边界（点击时 spawn、不归守护进程、失败让用户再点）
