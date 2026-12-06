## MODIFIED Requirements

### Requirement: 主进程窗口体系与桌面模式分发

Electron 主进程 MUST 以 `packages/ui/src/main/index.ts` 为单一入口：先按开关覆写 `console`，再用 `minimist` 解析命令行 `--mode` 并分发到不同角色；对桌面 UI 而言走 `default` 分支，设置进程角色为 `'ui'`，先动态调用 `openSettingWindow()` 创建主窗口并展示启动状态，同时在后台拉起守护进程（见「启动就绪状态与失败重试」）。主进程 MUST 定义 9 个 `BrowserWindow` 工厂（全部位于 `window/` 目录），其中除主窗口外的 8 个均为按需拉起的模态子窗口或置顶辅助窗口，各自持有模块级单例引用并在关闭时置回 `null`。所有窗口 MUST 使用一致的 `webPreferences`（同一 preload、`sandbox: false`），并遵循「开发用 `ELECTRON_RENDERER_URL`、生产用 `file://.../renderer/index.html` + hash」的统一页面加载逻辑。

自本变更起，用户可见的应用实例 SHALL 保持单例，且第二实例 **MUST NOT 丢弃自己的命令行参数**：它 SHALL 把 argv 转发给已在运行的首实例，由首实例据此决定行为（聚焦既有窗口、或按参数打开对应的界面），然后自身以正常退出码退出。

此前第二实例直接退出而不传递任何信息的行为不再满足要求——它使得「用某个 `--mode` 再次启动应用」这一操作无法生效。

#### Scenario: 无参或未知 mode 启动进入桌面 UI

- **WHEN** 主进程以无 `--mode` 参数、或以任何未被专门处理的 `--mode` 值启动
- **THEN** `switch` 落入 `default` 分支，设置 `globalThis.GEEKGEEKRUN_PROCESS_ROLE = 'ui'`，先动态 import 调用 `openSettingWindow()` 创建主窗口并展示启动状态，同时在后台启动守护进程；主窗口出现 MUST NOT 等待守护进程就绪

#### Scenario: 子窗口按需拉起并复用单例

- **WHEN** 某个模态/辅助窗口被其 IPC 或 feature 包装函数触发
- **THEN** 主进程创建对应 `BrowserWindow` 并加载其专属 hash 路由（如 `#/llmConfig`、`#/cookieAssistant`），窗口关闭时把其模块级单例引用置回 `null`

#### Scenario: 第二实例转发参数而非丢弃

- **WHEN** 应用已在运行时，用户以带参数的命令行再次启动它
- **THEN** 首实例 SHALL 收到该 argv 并据此响应，第二实例 SHALL 以正常退出码退出

#### Scenario: 重复启动同一界面不新增进程

- **WHEN** 应用已在运行，用户再次以相同参数启动
- **THEN** 系统 SHALL 聚焦已有窗口，MUST NOT 派生新的应用进程

### Requirement: 设置主窗口编排与应用菜单

`openSettingWindow()` MUST 作为桌面模式的编排中枢，按「抢单实例锁 → 等 `app.whenReady()` → 创建主窗口 → 装配 IPC → 注册全局快捷键 → 启动守护进程并等待就绪（与窗口展示并行，不阻塞窗口出现） → 注册退出清理」的时序执行；抢不到单实例锁时 MUST 立即 `app.exit(0)`。`createMainWindow()` MUST 创建固定 `1280×720`、`minWidth: 1280`、`autoHideMenuBar: true`、初始 `show: false` 的主窗口，并拦截 `window.open` 把站外链接交给系统浏览器（`shell.openExternal` 后 `return { action: 'deny' }`），同时把守护进程的 `worker-to-gui-message` 原样转发给渲染进程。应用菜单 MUST 通过对 `app-menu.ts` 的副作用 import 在模块求值时 `Menu.setApplicationMenu(...)` 装配，模板按平台分为 App（仅 macOS）、Edit、Help 三段，其中 Help 提供「为当前窗口打开调试工具」项（快捷键 `CommandOrControl+Shift+I`）。

#### Scenario: 已有 UI 进程时新实例退出

- **WHEN** 已有一个桌面 UI 进程在运行，用户再次启动
- **THEN** 新进程 `requestSingleInstanceLock()` 失败，立即 `app.exit(0)` 退出以保证桌面端单例

#### Scenario: 主窗口点击站外链接

- **WHEN** 主窗口内触发 `window.open`（站外链接）
- **THEN** `setWindowOpenHandler` 调 `shell.openExternal(details.url)` 用系统浏览器打开，并返回 `{ action: 'deny' }` 阻止新开 Electron 窗口

#### Scenario: 全部窗口关闭后退出应用

- **WHEN** 所有窗口被关闭
- **THEN** 主进程在 `window-all-closed` 中对任意平台一律 `app.quit()`，并调用 `closeDaemonClient` 断开守护连接

## ADDED Requirements

### Requirement: 启动就绪状态与失败重试

主窗口 SHALL 在守护进程就绪之前创建并展示启动状态页；启动状态页 MUST 反映真实的守护进程就绪结果，MUST NOT 以固定等待代替。守护进程就绪后 SHALL 路由到主界面，并 MAY 保留一个较短的最短展示时间以避免闪烁；等待超过约定阈值仍未就绪时，SHALL 展示「仍在启动」一类的进度提示。

启动失败时，启动状态页 SHALL 展示可理解的失败原因，并同时提供「重试」与「退出」两个操作。失败原因 MUST 优先来自派生子进程的退出状态或 stderr，其次才是等待超时；失败检测 MUST NOT 必须等满整个就绪上限才能得出结论。「重试」SHALL 重新执行守护进程拉起流程，并 MUST NOT 被用于抑制频繁重拉的节流窗口挡住；清理锁文件时 MUST 只清理本次派生的实例或已确认死亡的陈旧锁，MUST NOT 删除仍存活的实例的锁；若等待期间实例已经就绪，重试 SHALL 直接复用而 MUST NOT 重复派生。系统 MUST NOT 自动无限重试。「退出」SHALL 由用户明确触发并结束应用，MUST NOT 在失败路径上静默退出。

当失败原因是锁文件指向的实例仍存活但不响应时，启动状态页 SHALL 额外提供「强制重启」。该操作 MUST 要求用户二次确认，并在终止前核验锁文件记录的进程身份；只有确认该进程已经退出后，才可删除其锁并重新拉起。身份无法核验、或进程未能在限定时间内退出时，系统 MUST NOT 删除锁、MUST NOT 启动新实例，并 SHALL 保留可理解的失败提示。

独立助手模式、worker 与守护进程自身的启动行为 MUST NOT 因本要求改变；首次启动协议门槛、二次启动转发参数与桌面单例语义 SHALL 保持原样。

#### Scenario: 慢启动时窗口先出现并显示进度

- **WHEN** 守护进程启动耗时超过窗口创建时间，且在阈值内未就绪
- **THEN** 主窗口 SHALL 已显示启动状态页，并在超过阈值后展示「仍在启动」提示，MUST NOT 出现无窗口的空白等待

#### Scenario: 就绪后进入主界面

- **WHEN** 守护进程完成锁文件写入与 `/healthz` 就绪
- **THEN** 启动状态页 SHALL 路由到主界面；若页面展示时间短于最短展示时间，SHALL 延迟到最短时间后再切换

#### Scenario: 启动失败展示原因与操作

- **WHEN** 守护进程在就绪上限内未能启动成功（进程退出或超时）
- **THEN** 启动状态页 SHALL 展示失败原因，并提供「重试」与「退出」，MUST NOT 自动退出应用
- **AND** 若失败原因是实例存活但不响应，SHALL 额外提供「强制重启」

#### Scenario: 点击重试重新拉起

- **WHEN** 用户在失败状态点击「重试」
- **THEN** 系统 SHALL 立即重新执行拉起流程（保留清理陈旧锁），界面回到加载状态；成功后就绪并进入主界面

#### Scenario: 重试不误删仍存活实例的锁

- **WHEN** 用户点击「重试」，且锁文件记录的进程仍然存活
- **THEN** 重试 MUST NOT 删除该锁、MUST NOT 派生出第二个服务实例；若该实例仍然不可用，SHALL 返回可区分的失败原因

#### Scenario: 失败后实例已经就绪

- **WHEN** 上一次启动被判定失败后，锁文件指向的实例已经可以响应 `/healthz`
- **THEN** 重试 SHALL 直接复用该实例并进入主界面，MUST NOT 再次派生子进程

#### Scenario: 无响应实例提供强制重启

- **WHEN** 锁文件记录的进程存活且身份匹配，但 `/healthz` 持续不响应
- **THEN** 失败态 SHALL 显示「强制重启」，普通「重试」MUST NOT 终止该进程

#### Scenario: 强制重启的终止顺序

- **WHEN** 用户确认强制重启
- **THEN** 系统 SHALL 先核验进程身份，再依次尝试优雅终止与强制终止，确认进程退出后才删除指向它的锁并重新拉起
- **AND** 用户在确认框取消时 SHALL 不做任何操作，停留在失败态

#### Scenario: 身份无法核验时不误杀

- **WHEN** 锁记录的进程启动时间无法读取，或与锁的写入时间不匹配（进程号可能被复用）
- **THEN** 强制重启 MUST NOT 终止该进程、MUST NOT 删除锁，SHALL 提示需要人工处理

#### Scenario: 点击退出结束应用

- **WHEN** 用户在失败状态点击「退出」
- **THEN** 应用 SHALL 结束；若存在半启动的守护进程或会话，SHALL 由既有的单例与空转退出机制清理

#### Scenario: 独立助手模式不受影响

- **WHEN** 以独立助手 mode（messageBox / 五个助手）启动进程
- **THEN** 其启动流程 MUST NOT 经过桌面启动状态页，行为与本次变更前一致
