## ADDED Requirements

### Requirement: 自动开聊核心运行在 Playwright Chromium 基座

自动开聊核心 SHALL 通过 Playwright Chromium 基座启动浏览器并执行全部页面操作，包括导航、列表/详情读取、点击、输入、等待响应、cookie/localStorage 注入与关闭。MUST NOT 依赖 Puppeteer、puppeteer-extra 或 `PUPPETEER_EXECUTABLE_PATH`。

浏览器 SHALL 使用显式 `executablePath`；任务结束时 SHALL 关闭 Playwright context/browser，MUST NOT 依赖 `browser.process()` 等 Puppeteer 专属句柄。页面 `__vue__` 取值 SHALL 只返回 JSON 可序列化字段，MUST NOT 把 Vue 实例或响应式对象带过 `page.evaluate` 边界。

本迁移 MUST NOT 改变业务语义：筛选条件、列表粗筛、详情复核、开聊、标记不合适、AI 匹配记录、重试次数、退出原因与 SageTime 节奏 SHALL 与迁移前一致。

#### Scenario: 自动开聊 worker 启动浏览器

- **WHEN** 自动开聊 worker 开始一轮运行
- **THEN** 它 SHALL 经 Playwright Chromium 基座启动，显式传入已解析的浏览器路径
- **AND** MUST NOT 设置或读取 `PUPPETEER_EXECUTABLE_PATH`

#### Scenario: 页面读取与动作使用 Playwright 语义

- **WHEN** 核心读取职位列表/详情、点击职位或开聊按钮、等待 `friend/add.json` 等响应
- **THEN** 它 SHALL 使用 Playwright 的页面/元素/等待接口
- **AND** `__vue__` 读取结果 MUST 是可 JSON 序列化的字段子集

#### Scenario: 关闭与失联收尾

- **WHEN** 一轮运行结束、任务被停止，或与守护进程失联
- **THEN** 核心 SHALL 关闭 Playwright context/browser
- **AND** 退出原因与进程清理语义 SHALL 与迁移前一致

#### Scenario: 业务结果与迁移前等价

- **WHEN** 用同一份配置、同一批职位在迁移前后各跑一轮
- **THEN** 筛选通过/不通过、开聊、标记、落库条数与退出原因 SHALL 一致
- **AND** 任何差异 MUST 逐条归因为迁移回归或有意变更，MUST NOT 静默接受

### Requirement: 列表翻页逐页等待且 AI 判定分批

自动开聊核心 SHALL 在每次下滚加载职位列表时等待该页 `joblist` 响应后再读取列表，MUST NOT 在未收到新页响应时连续滚动到列表底部。列表阶段送给模型的未分析职位 SHALL 按固定批大小拆分，单次请求 MUST NOT 包含无上限的职位数量。

#### Scenario: 下滚加载下一页

- **WHEN** 列表需要下滚加载更多职位
- **THEN** 核心 SHALL 等待该页 `joblist` 请求的响应
- **AND** 若连续滚动超过约定时长仍无新页请求，SHALL 以明确错误终止本页加载，MUST NOT 无等待滚到底部

#### Scenario: 一次发现大量未分析职位

- **WHEN** 列表阶段有超过单批上限的未分析职位
- **THEN** 核心 SHALL 分批请求模型
- **AND** 每批决策 SHALL 按原列表下标合并，缓存回写 SHALL 与批次对应
