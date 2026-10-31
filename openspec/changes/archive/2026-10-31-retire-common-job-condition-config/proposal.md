## Why

「公共职位筛选条件」是一套跨流程共享筛选值的旁路配置：用户需要在独立窗口维护一份 `common-job-condition-config.json`，再在自动开聊页逐个字段勾选「使用在“公共职位筛选条件”中设置的值」。它带来三个持续成本：两套配置来源让运行时与界面都要做字段级路由；独立窗口/路由/IPC 增加维护面；默认配置里那个永远为空的共享文件让新用户误以为必须配置它。实际使用中，共享配置只服务少数多流程用户，却让主配置页多出 5 组开关和按钮。

本次是**破坏性变更**：彻底移除共享配置能力，把已勾选的共享值在升级时一次性合并回各流程自己的配置文件，使自动开聊与催单只保留单一配置来源。

## What Changes

- **BREAKING**：删除「全局设置 → 公共职位筛选条件」入口、`/commonJobConditionConfig` 路由与页面、独立模态窗口、`common-job-condition-config` / `save-common-job-condition-config` IPC，以及 `common-job-condition-config-updated` 广播。
- **BREAKING**：删除主配置页 5 组「使用在“公共职位筛选条件”中设置的值」复选框、「填入公共职位筛选条件的值」「编辑公共职位筛选条件」按钮，以及只读回显公共值的分支；这些字段恢复为只编辑 `boss.json` / `target-company-list.json` 自身值。
- **BREAKING**：删除 `boss.json.fieldsForUseCommonConfig`、`runtime-file-utils.mjs` 中「common 配置缺失时从旧 boss.json 生成」的旧迁移，以及 worker / 催单流程里按开关切换数据源的分支。筛选条件快照与条件查看器不再包含该开关。
- 删除 `common-job-condition-config.json` 模板、配置文件清单与守护进程白名单；已存在的用户文件保留在磁盘上作为备份，不再被读取。
- **升级迁移**：模块加载时读取 `boss.json.fieldsForUseCommonConfig`，对每个为真的字段组，把 `common-job-condition-config.json` 中的实际值合并进 `boss.json`（城市、薪资、职位详情三正则与匹配逻辑、屏蔽公司正则）和 `target-company-list.json`（期望投递公司），随后删除 `fieldsForUseCommonConfig`。迁移幂等、可重入，且先写公司名单再写 `boss.json`，使中断后仍能重试。
- 新增迁移与清理的单测：覆盖全部字段组、只勾选部分字段、未勾选/无开关、共享文件缺失或损坏、重复加载幂等、公司名单覆盖语义、迁移后运行时直接读取私有配置。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `configuration`: 删除「共用职位条件与 fieldsForUseCommonConfig 路由」与旧的「共用配置缺失时的一次性升级迁移」；`boss.json` 不再包含共享开关；模板/文件清单不再包含 `common-job-condition-config.json`；新增「共享配置退役时的一次性合并迁移」要求。
- `desktop-app`: 模态窗口统一惯用法清单中移除 `common-job-condition`。

## Impact

- **UI 渲染层**：`GeekAutoStartChatWithBoss/index.vue`、`ReadNoReplyReminder.vue`、`GlabalConfigPart.vue`、`router/index.ts`、`FilterConditionViewer`、`NotSuitStrategyCard`；删除 `CommonJobConditionConfig` 页面及其测试。
- **UI 主进程**：删除 `features/common-job-condition.ts`、`window/commonJobConditionConfigWindow.ts` 及其测试；清理 `OPEN_SETTING_WINDOW/ipc` 的 IPC 与保存白名单字段；清理 `READ_NO_REPLY_AUTO_REMINDER_MAIN` 的共享配置读取。
- **worker**：`geek-auto-start-chat-with-boss/index.mjs` 改为只读 `boss.json` / `target-company-list.json`；`runtime-file-utils.mjs` 用新迁移替换旧迁移；`filter-condition-snapshot.mjs` 去掉共享开关字段。
- **daemon**：`config.service.ts` 白名单移除 `common-job-condition-config.json`。
- **模板**：删除 `default-config-file/common-job-condition-config.json`，并从 `configFileNameList` / 默认内容映射中移除。
- **E2E**：删除 `common-job-condition.spec.ts`；清理各 `launchWithBoss` fixture 中的 `fieldsForUseCommonConfig`。
- **数据**：`common-job-condition-config.json` 不再由程序创建或读取；用户已有文件不退删，作为迁移前的值备份。
