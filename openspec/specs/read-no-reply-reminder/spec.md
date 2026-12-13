# read-no-reply-reminder Specification

## Purpose
已读不回自动复聊：作为 worker 子进程无限轮询聊天列表，粗筛出超时未回的会话并进入
细判，按跟进时限与间隔节流（含发送闸门）后生成开场或复聊内容——优先用表情与模板，
失败时回退到 LLM——再发送并落库。

## Requirements

### Requirement: 作为 worker 子进程运行并驱动无限重试外循环

已读不回自动复聊 SHALL 作为 Electron 主进程按 `--mode` 分发的内部 worker 子进程运行，而非常驻服务；用户侧 `mode=readNoReplyAutoReminder` 先起守护、再以 `mode=readNoReplyAutoReminderMain` 拉起真正的 worker，worker 侧动态 import 本流程的 `runEntry()` 执行。`runEntry` MUST 以 `while (true)` 反复调用 `mainLoop()`，并在每轮 `finally` 中清空 `pageMapByName['boss']` 后 `sleep(rerunInterval)`；`rerunInterval` 取环境变量 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`，非数字时默认 5000ms。

自本变更起，致命错误的终止方式 SHALL 改为「先上报退出原因、再以统一退出码退出」（见 `daemon-service`）。**哪些错误算致命、各自对应哪个原因，一字不变**——变的只是承载方式：不再以数字退出码传出。

#### Scenario: 用户触发已读不回复聊

- **WHEN** 用户以 `mode=readNoReplyAutoReminder` 发起流程
- **THEN** 主进程先 `launchDaemon()` 起守护进程
- **AND** 再通过 `runCommon` 以 `mode=readNoReplyAutoReminderMain` 拉起 worker 子进程执行 `runEntry()`

#### Scenario: 可重试错误按间隔重入循环

- **WHEN** 某轮 `mainLoop()` 抛出的错误消息未命中任何已知致命分支（如 `THROW_FOR_RETRY`、`CAPTCHA_PASSED_AND_NEED_RESTART`、细判空数组等）
- **THEN** 不退出进程，`finally` 中清空 boss 页引用
- **AND** `sleep(rerunInterval)` 后进入下一轮 `while (true)` 循环

#### Scenario: 致命错误映射退出码并终止进程

- **WHEN** 某轮 `mainLoop()` 抛出的错误消息命中已知分支（`LOGIN_STATUS_INVALID`/`ERR_INTERNET_DISCONNECTED`/`ACCESS_IS_DENIED`/`PUPPETEER_IS_NOT_EXECUTABLE`/`CANNOT_FIND_A_USABLE_MODEL`）
- **THEN** 流程 MUST 先上报对应的退出原因，再以统一的失败退出码终止 worker 进程，不再进入下一轮循环

### Requirement: 前置关卡校验与退出原因映射

在进入遍历循环前，流程 SHALL 串联多道关卡（按实际顺序）：校验浏览器可执行文件、校验 cookie 格式、经 `bootstrap()` 以 `headless:false`、视口 `1440×800` 启动浏览器并注入 `boss-cookies.json` 与 `boss-local-storage.json`、打开聊天页、按落地 URL 分流处理未登录/403/验证码、关闭「设置密保」弹窗。关键关卡（`worker-launch`、`puppeteer-executable-check`、`basic-cookie-check`、`login-status-check`）MUST 通过 `sendToDaemon` 上报 `prerequisite-step-by-step-check`（浏览器启动与聊天页打开等步骤不上报）。

各失败场景 MUST 映射到既定的**退出原因**：`LOGIN_STATUS_INVALID`（含 cookie 格式校验失败）、`ERR_INTERNET_DISCONNECTED`、`ACCESS_IS_DENIED`、`PUPPETEER_IS_NOT_EXECUTABLE`、`LLM_UNAVAILABLE`。（`COOKIE_INVALID` 虽在注册表中定义，但本 worker 不产出该原因。）自本变更起这些原因 SHALL 经上报传出，MUST NOT 再以数字退出码承载；原因的名称、触发条件与关卡顺序均不变。

#### Scenario: 聊天页落到未登录地址

- **WHEN** 打开聊天页后落地 URL 落到 `/web/user/`
- **THEN** 视为未登录，清除 cookie 并引导重新登录
- **AND** 抛 `THROW_FOR_RETRY` 触发整轮重试

#### Scenario: 命中验证码滑块页

- **WHEN** 聊天页落到 `verify-slider`
- **THEN** 等待 `zpAntispam/v2/geetest/validate` 响应
- **AND** 仅当 `validateRes.code === 0`（验证通过）时存储验证结果并抛 `CAPTCHA_PASSED_AND_NEED_RESTART` 触发重启

#### Scenario: 找不到可用浏览器

- **WHEN** 定位浏览器可执行文件失败（含自动查找也失败）
- **THEN** 提示用户并上报退出原因 `PUPPETEER_IS_NOT_EXECUTABLE`，随后以统一的失败退出码退出

### Requirement: 读取页面 Vue 内部状态遍历聊天列表并环形滚动

流程 SHALL 不调用任何 BOSS 后端 API，而是通过 `page.evaluate` 读取 `.main-wrap .chat-user` 组件挂在 DOM 上的 `__vue__` 内部 `list` 状态获取聊天列表项。因列表为前端虚拟滚动列表，流程 MUST 使用模块内游标 `cursorToContinueFind`（初值 0）从当前位置向后查找候选，实现「从头滚到尾、到尾再回头」的环形扫描，无需一次性加载整个列表。

#### Scenario: 当前渲染窗口内命中候选

- **WHEN** `findIndex` 谓词命中候选（`toCheckItemAtIndex >= 0`）
- **THEN** 把游标移到命中处并调用 `scrollToIndex` 让目标项进入视口
- **AND** 按 `encryptJobId` 在真实 `li` 中反查匹配项拿到 `ElementHandle` 后 `click()` 进入会话
- **AND** `waitForResponse` 阻塞到 `wapi/zpchat/geek/historyMsg` 返回后再做细判

#### Scenario: 未命中且列表尚未加载到底

- **WHEN** 谓词未命中且列表尾部 `.finished` 文案不含「没有」
- **THEN** 把游标推到 `length - 1` 并 `scrollToBottom()` 触发加载更多
- **AND** `sleep(3000)` 后 `continue` 重新扫描

#### Scenario: 未命中且列表已全部加载

- **WHEN** 谓词未命中且列表尾部 `.finished` 文案包含「没有」
- **THEN** 游标归零并 `scrollToIndex(0)` 回到顶部
- **AND** `sleep(10000)` 后重新从头扫描

### Requirement: 已读不回的粗筛谓词与进入会话后的细判

列表侧候选 SHALL 由单个 `findIndex` 谓词决定，谓词以 `&&` 短路串联「游标起点约束、公司黑名单过滤、跟进时限过滤」三道过滤，再叠加核心命中式：A 我方末条已读（`lastIsSelf && lastMsgStatus===HAS_READ && !lastText.includes('你撤回了') && !unreadCount`）、A′ 特定系统模板文案且无未读、或 B 对方开场问题待答（`!lastIsSelf && lastText==='开场问题，期待你的回答'`）。进入会话后，流程 MUST 用 `.message-content .chat-record` 组件的真实历史消息、经 `messageForSaveFilter`（过滤系统通知与自动打招呼）二次确认，不以列表快照作为最终依据。

#### Scenario: 我方末条已被读且无未读

- **WHEN** 某列表项最后一条为我方发送、`lastMsgStatus === HAS_READ`、不含撤回文案且 `unreadCount` 为 0
- **THEN** 该项被粗筛谓词判为「已读不回」候选

#### Scenario: 对方抛出开场问题待答

- **WHEN** 某列表项 `!lastIsSelf` 且 `lastText === '开场问题，期待你的回答'`
- **THEN** 该项被判为候选，且该 B 分支不受 `unreadCount` 未读数约束

#### Scenario: 公司命中黑名单

- **WHEN** 开启公司黑名单过滤且 `brandName` 匹配 `blockCompanyNameRegExp`
- **THEN** 该列表项被谓词跳过、不作为候选

### Requirement: 跟进时限与跟进间隔节流及会话侧发送闸门

节流参数 SHALL 一次性从 `boss.json > autoReminder.*` 读入并带代码默认值兜底（如 `throttleIntervalMinutes` 默认 10、`rechatLimitDay` 默认 21、`recentMessageQuantityForLlm` 默认 8），worker 侧 MUST 直接取值而不做任何范围钳制（数值范围约束仅存在于渲染层表单）。会话侧是否真正发送 MUST 由一个复合 `if` 同时满足以下五项决定：岗位仍在招、期望职位匹配（若开启）、历史末条为我方且已读、对方尚未真正回复（`bothTalked===false` 或过滤后无任何非我方消息）、以及距上次我方发消息已超过 `(throttleIntervalMinutes + 4*Math.random()) * 60000` 的随机抖动间隔。闸门不通过则 `cursorToContinueFind += 1` 跳过。

#### Scenario: 跟进时限内的会话才作为候选

- **WHEN** 某会话 `+new Date() - updateTime` 已超过 `rechatLimitDay * 24h`
- **THEN** 该会话被粗筛谓词的时限过滤排除、不再复聊

#### Scenario: 跟进间隔叠加随机抖动限制打扰频率

- **WHEN** 会话通过其余闸门条件但距上次我方发消息不足 `(throttleIntervalMinutes + 4*Math.random())` 分钟
- **THEN** 闸门不放行
- **AND** `cursorToContinueFind += 1` 跳过该项继续查找下一个

#### Scenario: 手工写入越界配置值

- **WHEN** 用户直接编辑 `boss.json` 写入越界值（如上下文条数 50、跟进间隔 0）
- **THEN** worker 以 `?? 默认值` 原样采用该值、不做钳制
- **AND** 仅渲染层表单下次加载时纠回

### Requirement: 岗位关闭检查与发送后落库

发送闸门第一条 SHALL 依赖 `checkJobIsClosed()`：读会话 `encryptJobId` 查本地 `JobHireStatusRecord`；若无记录或记录为 `HIRING` 且距上次探测超 6 小时，则点开岗位详情页、用 `cheerio` 解析 `.job-status` 文案判定为 `CLOSED`/`DELETED`/`HIRING` 并落库；只要状态不是 `HIRING` 即视为已关闭并跳过提醒。每处理完一个会话（无论是否发送），流程 MUST 调用 `saveCurrentChatRecord` 把 BOSS 信息与聊天记录写入 sqlite（`BossInfo`、`ChatMessageRecord`）。

#### Scenario: 岗位已关闭时跳过提醒

- **WHEN** `checkJobIsClosed()` 解析岗位详情页得到状态非 `HIRING`
- **THEN** 视为岗位已关闭，发送闸门第一条不满足、不发送提醒

#### Scenario: 岗位状态缓存过期时重新探测

- **WHEN** 本地 `JobHireStatusRecord` 记录为 `HIRING` 且距上次探测超过 6 小时
- **THEN** 点开岗位详情页重新解析并 `saveJobHireStatusRecord` 落库

#### Scenario: 会话处理结束后落库

- **WHEN** 一个会话处理完毕（无论是否实际发送消息）
- **THEN** `saveCurrentChatRecord` 读取 `userInfo`/`boss`/`records$` 并写入 sqlite

### Requirement: 复聊内容生成的开场与复聊双路径及表情/LLM 回退策略

闸门放行后，流程 SHALL 先计算 `messageList`（历史中 `bizType!==101` 的我方消息取末尾 `recentMessageQuantityForLlm` 条），并据其是否为空分为「首次开场」与「已聊过复聊」两条路径。开场路径按 `openContentSource` 选择发送常量文案或 LLM 生成（LLM 出错回退发 `constantOpenContent`）；复聊路径按 `rechatContentSource` 选择发盼回复表情或 LLM 生成，LLM 出错时再按 `rechatLlmFallback` 决定回退发表情或抛错退出。发盼回复表情 MUST 通过模拟点击（表情入口 → 第 3 个表情分类 → `title=盼回复` 表情图）实现；LLM 内容 MUST 由 `requestNewMessageContent` 组装 `system`（简历 markdown 模板，占位符 `__REPLACE_REAL_RESUME_HERE__` 替换为**所有已启用简历**的 LLM 投影——按 `# 简历：别名` 分节拼接，不含联系方式等个人信息）+ `user`（开场模板）+ 历史我方消息 few-shot 去重上下文生成，模型经 `pickLlmConfigFromList` 按 `serveWeight` 加权随机从 `llm.json` 选取、失败换模、全灭抛 `CANNOT_FIND_A_USABLE_MODEL`。

启用简历指 `resumes.json` 中 `enabled !== false` 的条目；缺少有效启用简历时 MUST NOT 启动（见「启动前使用启用简历的有效性校验」）。被关闭的简历 MUST NOT 出现在提示词中。

#### Scenario: 首次开场且配置为常量文案

- **WHEN** `messageList` 为空且 `openContentSource === CONSTANT_CONTENT`
- **THEN** 直接 `sendMessage(constantOpenContent)` 发送常量开场白

#### Scenario: 复聊 LLM 生成失败按回退策略处理

- **WHEN** `messageList` 非空、`rechatContentSource === GEMINI_WITH_CHAT_CONTEXT` 且 `getGptContent` 抛错
- **THEN** 若 `rechatLlmFallback === SEND_LOOK_FORWARD_EMOTION` 则回退发盼回复表情
- **AND** 若 `rechatLlmFallback === EXIT_REMINDER_PROGRAM` 则 `throw err` 让流程退出

#### Scenario: 全部模型不可用

- **WHEN** LLM 请求逐个失败并把模型加入 `blockModelSet` 直至无可用模型
- **THEN** 抛 `CANNOT_FIND_A_USABLE_MODEL`，上层映射为退出码 `LLM_UNAVAILABLE=86`

#### Scenario: 使用所有启用简历生成内容

- **WHEN** 简历库中启用「简历1」「简历2」，关闭「简历3」
- **THEN** 提示词中 `__REPLACE_REAL_RESUME_HERE__` MUST 被替换为「简历1」「简历2」的 LLM 投影
- **AND** MUST NOT 包含「简历3」的内容

### Requirement: 启动前使用启用简历的有效性校验

在「已读不回自动复聊」页触发需要大模型生成内容的入口时（「开始提醒」且开场白或跟进话术任一选择「由大语言模型生成」，或「使用当前配置模拟已读不回自动复聊过程」），界面 SHALL 在启动 worker / 打开模拟窗口之前校验**所有已启用简历**（`resumes.json` 中 `enabled !== false` 的条目）：至少一份启用简历通过有效性判定（content 存在、第一条工作经历公司名称非空、第一条项目经历项目名称非空）。

启用池为空或没有任何有效启用简历时，系统 MUST 阻止本次启动，并弹出引导确认框：没有启用任何简历时提示「没有启用任何简历；您需要在简历维护中启用至少一份简历」，否则提示「简历内容无效；您需要编辑一下您的简历」。确认 SHALL 打开简历维护窗口，取消 SHALL 仅关闭对话框；两条分支下本次运行 MUST NOT 自动继续——用户修复后须重新点击入口。选择纯固定文案 / 盼回复表情时 MUST NOT 校验简历。

该页 SHALL 展示所有启用简历的别名（没有启用时显示「未启用」）与第一份启用简历的期望职位，并在摘要旁提供「编辑简历」按钮，点击后打开与全局设置入口共享的简历维护窗口；维护窗口关闭后页面 SHALL 重新读取简历摘要。左侧「全局设置 → 简历维护」入口 MUST 保留。

#### Scenario: 开始提醒时启用简历无效

- **WHEN** 开场白或跟进话术选择大模型生成，且唯一启用的简历缺少第一条工作经历的公司名称
- **THEN** 系统 MUST 弹出简历无效确认框，且 MUST NOT 启动 worker
- **AND** 用户点击「好的，去编辑我的简历」后 SHALL 打开简历维护窗口，运行仍不会自动继续

#### Scenario: 没有启用任何简历

- **WHEN** 所有简历的启用开关都关闭，用户点击「开始提醒」或模拟测试
- **THEN** 系统 MUST 弹出「没有启用任何简历」确认框，且 MUST NOT 启动
- **AND** 确认后 SHALL 打开简历维护窗口

#### Scenario: 取消无效提示

- **WHEN** 简历无效确认框弹出后用户点击取消
- **THEN** 对话框 SHALL 关闭，页面保持不变，MUST NOT 启动 worker

#### Scenario: 模拟测试同样校验

- **WHEN** 用户点击「使用当前配置模拟已读不回自动复聊过程」且启用简历池没有有效简历
- **THEN** 系统 MUST 弹出同一确认框，且 MUST NOT 打开模拟窗口

#### Scenario: 纯固定文案不校验简历

- **WHEN** 开场白与跟进话术都未选择大模型生成，用户点击「开始提醒」
- **THEN** 系统 MUST NOT 因简历缺失而阻止启动

#### Scenario: 从已读不回页打开简历维护

- **WHEN** 用户点击「已读不回自动复聊」页简历摘要旁的「编辑简历」按钮
- **THEN** 系统 SHALL 打开简历维护模态窗口
- **AND** 窗口关闭后页面 SHALL 重新读取启用简历摘要并显示最新别名

### Requirement: 页面展示启用简历摘要

「已读不回自动复聊」页 SHALL 展示当前所有已启用简历的别名与默认启用简历的期望职位；没有启用简历时 SHALL 显示「未启用」并提示前往简历维护，MUST NOT 显示被关闭简历的内容。

#### Scenario: 展示启用简历

- **WHEN** 启用「简历1」「简历2」两份简历，第一份启用简历填写了期望职位「前端工程师」
- **THEN** 页面 SHALL 显示「简历1、简历2」与「当前简历中填写的期望职位：前端工程师」

#### Scenario: 没有启用简历时显示占位

- **WHEN** 所有简历都被关闭
- **THEN** 页面 SHALL 显示「当前使用简历：未启用」，期望职位显示「-」，并提示前往「全局设置 → 简历维护」
