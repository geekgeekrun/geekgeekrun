## 1. 标识错配

- [x] 1.1 查询名改为 `autoStartChatRecord` / `jobLibrary`
- [x] 1.2 集中声明为 `DaemonClient.RECORD_QUERY_NAMES`
- [x] 1.3 `getJobHistory` 路由改为 `/api/records/job-history/:encryptJobId`

## 2. 能力就绪开关

- [x] 2.1 `RegisterOptions` 新增 `pendingEndpointsReady`（默认 false）
- [x] 2.2 5 个待落地工具改为按开关注册
- [x] 2.3 名字单列 `PENDING_READ_TOOL_NAMES` / `PENDING_WRITE_TOOL_NAMES`
- [x] 2.4 `DaemonClient` 侧方法保留，并注明对端未实现

## 3. 契约测试

- [x] 3.1 新增 `tool-contract.test.ts`：起真实 daemon，每个 handler 真调一次
- [x] 3.2 断言输出不以 `Error:` 开头
- [x] 3.3 断言「注册清单 == ALL_TOOL_NAMES」
- [x] 3.4 断言「调用顺序表覆盖全部工具」，新增工具不会被漏测
- [x] 3.5 断言 `RECORD_QUERY_NAMES` 每个名字都被真实 daemon 接受
- [x] 3.6 反向断言：写错的查询名确实会被拒绝（证明上一条是有效的）
- [x] 3.7 **验证能看见失败**：把查询名退回 `chat_records`，对应用例立刻红

## 4. 既有测试同步

- [x] 4.1 `write-gate.test.ts` 的「写类清单固定不变」按新划分更新
- [x] 4.2 新增「默认不注册待落地工具」与「打开开关后才注册」两例

## 5. 验收

- [x] 5.1 `pnpm test:unit` 全绿
- [x] 5.2 兑现 `redactor.ts` 注释里「遍历全部工具输出」的承诺
