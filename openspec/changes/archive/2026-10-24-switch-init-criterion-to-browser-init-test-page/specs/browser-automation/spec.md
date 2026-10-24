## MODIFIED Requirements

### Requirement: 浏览器进程启动失败的重试与征询

浏览器进程**启动失败**（`launch` 抛错，包括可执行文件存在但并非浏览器、启动即崩溃、临时 profile 无法创建）时，系统 SHALL 按指数退避重试；成功启动一次后 MUST 立即把计数清零。

本重试与征询**只适用于本次运行的首轮初始化**。首次初始化完成的判据是 **「浏览器初始化测试页面访问」通过**：浏览器打开本程序自带的测试页（`packages/ui/resources/browser-init-test.html`），页面上 `#geekgeekrunBrowserInitResult` 元素的文本（去首尾空白后）SHALL 等于 `GEEKGEEKRUN_BROWSER_INIT_DONE_FLAG`；读到该标记后系统 SHALL 关闭该页面并视为初始化完成。元素缺失、文本为空或不等于标记，一律 MUST 视为该次启动失败。初始化完成之后，系统 MUST NOT 再累计启动失败计数、MUST NOT 再弹征询；此后的启动失败按固定 5 秒间隔重试（沿用外层循环，不另设退避）。

退避节奏 SHALL 为：首次等待 5 秒，之后每次翻倍，封顶 60 秒；**最多尝试 3 次**（首次 + 2 次重试，2 次等待，合计 15 秒）。第 3 次失败之后 MUST NOT 再静默重试。

每次启动失败 MUST 删除该次尝试新建的临时 profile 目录——失败循环不得持续泄漏目录。

次数用尽后，系统 SHALL 以征询弹窗询问是否继续，弹窗 MUST 同时包含**时间窗与次数**（形如「浏览器进程在 xx 秒内重启了 xx 次」）以及「配置可能存在问题」的判断，并 MUST 提供两个选项：

1. **继续运行**，且为默认项：其标签后跟随倒计时，时长 SHALL 等于下一次退避的等待；倒计时结束 MUST 等价于选中该项；
2. **中止执行**。

征询的三种收场：

- 选择继续（或倒计时结束）→ 计数 SHALL 清零，重新开始一轮；
- 选择中止 → 任务 MUST 以 `USER_REFUSED_CONTINUE` 结束，该原因不可重启；
- 征询无法呈现（守护进程不可用等）→ 任务 MUST 以 `BROWSER_LAUNCH_FAILED` 结束，该原因不可重启；系统 MUST NOT 假定用户同意继续。

本要求适用于所有由守护进程派生、需要自行启动浏览器的任务（自动开聊、已读不回）。浏览器启动成功之后发生的运行期故障 MUST NOT 计入本重试计数。

#### Scenario: 连续失败按指数退避

- **WHEN** 浏览器连续启动失败 2 次
- **THEN** 各次重试前的等待 SHALL 依次为 5、10 秒
- **AND** 第 3 次失败后 MUST NOT 再静默重试，MUST 进入征询

#### Scenario: 启动成功即复位

- **WHEN** 浏览器在若干次失败后启动成功，随后再次启动失败
- **THEN** 计数 SHALL 已清零
- **AND** 下一次等待 SHALL 从 5 秒重新开始

#### Scenario: 耗尽后弹窗，默认项带倒计时

- **WHEN** 第 3 次启动失败且征询弹窗成功呈现
- **THEN** 弹窗 SHALL 含「在 xx 秒内重启了 3 次」的时间窗与次数
- **AND** 「继续运行」按钮 SHALL 显示倒计时，时长等于下一次退避的等待
- **AND** 倒计时结束时 MUST 按「继续运行」处理

#### Scenario: 用户选择继续后重新计数

- **WHEN** 用户在弹窗中选「继续运行」
- **THEN** 计数 SHALL 清零，浏览器 SHALL 被再次尝试启动
- **AND** 若再次连续失败 3 次，MUST 再次征询

#### Scenario: 用户选择中止

- **WHEN** 用户在弹窗中选「中止执行」
- **THEN** 任务 SHALL 以 `USER_REFUSED_CONTINUE` 结束
- **AND** MUST NOT 被自动重启

#### Scenario: 征询无法呈现

- **WHEN** 守护进程不可用，征询弹窗无法呈现
- **THEN** 任务 SHALL 以 `BROWSER_LAUNCH_FAILED` 结束
- **AND** MUST NOT 继续重试

#### Scenario: 配置成非浏览器的可执行文件

- **WHEN** 浏览器可执行文件路径指向一个存在且可执行、但并非浏览器的程序
- **THEN** 每次启动尝试 SHALL 被视为失败并进入退避
- **AND** 该次尝试创建的临时 profile 目录 SHALL 被删除
- **AND** 3 次之后 MUST 进入征询，而不是无限重试

#### Scenario: 运行期故障不计入启动重试

- **WHEN** 浏览器启动成功、任务运行一段时间后因页面或网络原因失败并重新启动
- **THEN** 启动失败计数 MUST NOT 因该运行期故障而累积

#### Scenario: 初始化完成之前的失败仍退避

- **WHEN** 首次初始化尚未完成（「浏览器初始化测试页面访问」未通过），浏览器反复启动失败
- **THEN** 系统 SHALL 仍按 5、10 秒退避，并在第 3 次失败后进入征询

#### Scenario: 初始化完成之后的启动失败不再退避、不再征询

- **WHEN** 本次运行已经通过「浏览器初始化测试页面访问」，随后浏览器重启失败
- **THEN** 系统 MUST NOT 累计启动失败计数
- **AND** MUST NOT 弹出征询弹窗
- **AND** 后续重试 SHALL 使用固定 5 秒间隔

#### Scenario: 测试页标记不匹配视为启动失败

- **WHEN** 浏览器能启动，但测试页上的标记不等于 `GEEKGEEKRUN_BROWSER_INIT_DONE_FLAG`
- **THEN** 该次启动 SHALL 计为失败并进入退避
- **AND** MUST NOT 视为首次初始化完成
- **AND** 测试页 SHALL 被关闭

#### Scenario: 测试页通过后关闭页面

- **WHEN** 浏览器打开测试页并读到约定标记
- **THEN** 系统 SHALL 关闭该测试页
- **AND** SHALL 把「浏览器初始化测试页面访问」标记为完成
