## 1. 升级迁移与单测

- [x] 1.1 在 `runtime-file-utils.mjs` 用「共享配置退役合并迁移」替换旧的一次性生成迁移：按 `fieldsForUseCommonConfig` 的 5 个字段组从 `common-job-condition-config.json` 取值，写入 `boss.json` / `target-company-list.json`；先写公司名单、最后删除开关；无开关时不写盘。验证：`pnpm exec vitest run packages/geek-auto-start-chat-with-boss/runtime-file-utils.test.mjs` 通过。**实现说明**：写盘改用 `writeConfigFile(..., { isSync: true })` 时真正同步抛错——原实现是 `async` 函数，同步分支的异常会变成未处理的 Promise 拒绝，迁移的 try/catch 与「先公司名单、后 boss.json」顺序都失去意义；`writeConfigFile` 改为普通函数，异步分支仍返回 Promise
- [x] 1.2 重写 `runtime-file-utils.test.mjs` 的迁移用例：全部字段组、只勾选部分、无开关/全假、共享文件缺失、共享文件损坏、重复 import 幂等、公司名单只写 `target-company-list.json`。验证：每个用例在缺陷存在时能红（人为改错映射后确认 3 条测试失败）
- [x] 1.3 补运行时读取断言：迁移后 `boss.json` / `target-company-list.json` 的值即为生效值，删除共享文件后 worker 读取逻辑仍可用。验证：断言并入 1.2 的「全部字段组」用例
- [x] 1.4 从 `configFileNameList` 与默认模板映射移除 `common-job-condition-config.json`，删除模板文件。验证：`runtime-file-utils.test.mjs` 中「首启不生成共享文件」断言通过

## 2. 运行时与快照清理

- [x] 2.1 清理 `geek-auto-start-chat-with-boss/index.mjs` 的共享配置读取与字段级路由，直接读 `boss.json` / `target-company-list.json`。验证：相关 `filter-evaluator` / `filter-condition-snapshot` 单测通过，搜索不到 `fieldsForUseCommonConfig`
- [x] 2.2 清理 `ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts` 的共享配置读取，职位类型与屏蔽公司正则直接取 `boss.json`。验证：催单相关单测通过
- [x] 2.3 `filter-condition-snapshot.mjs` 移除 `fieldsForUseCommonConfig`，`schemaVersion` 升为 2；同步更新快照单测与查看器单测 fixture。验证：`pnpm exec vitest run packages/geek-auto-start-chat-with-boss/filter-condition-snapshot.test.mjs` 通过
- [x] 2.4 清理 `FilterConditionViewer` 的「共用字段来源」分组与相关测试断言。验证：对应组件单测通过

## 3. 主配置页与催单页 UI 清理

- [x] 3.1 `GeekAutoStartChatWithBoss/index.vue` 删除 5 组「使用在“公共职位筛选条件”中设置的值」复选框、「填入公共职位筛选条件的值」「编辑公共职位筛选条件」按钮及只读回显分支，字段恢复为始终可编辑；删除 `commonJobConditionConfig` ref、事件监听、`fillCommonConfigField`、`handleClickConfigCommonJobCondition`。验证：页面源码搜索不到 `公共职位筛选条件`；配置页 E2E 通过
- [x] 3.2 清理薪资/职位详情相关 computed 与模板中的共享配置分支（`salaryMarkAsNotSuitLabelText`、`isShowSalaryMarkAsNotSuitStrategy`、`getJobDetailRegExpMatchLogicConfig` 调用参数等）。验证：配置页 E2E 能正常渲染并保存
- [x] 3.3 `NotSuitStrategyCard.vue` 去掉 `commonConfig` prop 与 `effective()` 路由，直接用表单值；更新其单测 fixture。验证：`NotSuitStrategyCard.test.ts` 通过
- [x] 3.4 `ReadNoReplyReminder.vue` 去掉共享配置读取、监听与 `*ForRender` computed，直接展示 `boss.json` 值；同步清理其单测中的 `fieldsForUseCommonConfig` 与事件监听用例。验证：`ReadNoReplyReminder.test.ts` 通过

## 4. 删除共享配置入口与窗口

- [x] 4.1 删除左侧「公共职位筛选条件」入口及其测试断言；删除路由 `/commonJobConditionConfig` 与路由测试断言。验证：`GlabalConfigPart.test.ts`、`router/index.test.ts` 通过
- [x] 4.2 删除 `page/CommonJobConditionConfig` 页面与测试、`window/commonJobConditionConfigWindow.ts`、`features/common-job-condition.ts` 及其测试。验证：全仓搜索不到 `common-job-condition-config` 的活代码引用
- [x] 4.3 清理 `OPEN_SETTING_WINDOW/ipc` 的 `common-job-condition-config` handler、`common-job-condition-config-updated` 广播与 `fieldsForUseCommonConfig` 保存分支。验证：主进程相关单测通过，`pnpm verify:modules` 通过
- [x] 4.4 从 daemon `ALLOWED_CONFIG_FILES` 移除 `common-job-condition-config.json`，同步更新白名单测试。验证：`pnpm exec vitest run packages/daemon/src/config/config.service.test.ts` 通过
- [x] 4.5 删除 `e2e/common-job-condition.spec.ts`，清理各 E2E fixture 中的 `fieldsForUseCommonConfig`。验证：`pnpm verify:modules` 通过，配置页 E2E 通过

## 5. 验收

- [x] 5.1 `openspec validate retire-common-job-condition-config --strict` 通过
- [x] 5.2 全量单测与覆盖率通过（`pnpm test:unit`、`pnpm test:coverage`），迁移相关测试在缺陷存在时能红。结果：169 文件 / 1647 用例全绿，行覆盖率 83.5%
- [x] 5.3 `pnpm verify`、`pnpm verify:typecheck-ratchet` 通过。类型错误从 117 降到 114，基线已下调
- [x] 5.4 `pnpm --filter geekgeekrun-ui build` 与 `build:unpack` 后 `auto-chat-config.spec.ts` E2E 通过；确认页面上不再出现「公共职位筛选条件」相关控件。结果：配置页 20 条 + 催单页 4 条 E2E 全绿
