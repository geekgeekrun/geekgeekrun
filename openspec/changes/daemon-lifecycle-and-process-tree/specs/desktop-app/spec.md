## MODIFIED Requirements

### Requirement: 主进程窗口体系与桌面模式分发

Electron 主进程 MUST 以 `packages/ui/src/main/index.ts` 为单一入口：先按开关覆写 `console`，再用 `minimist` 解析命令行 `--mode` 并分发到不同角色；对桌面 UI 而言走 `default` 分支，设置进程角色为 `'ui'`、拉起守护进程后动态调用 `openSettingWindow()`。主进程 MUST 定义 9 个 `BrowserWindow` 工厂（全部位于 `window/` 目录），其中除主窗口外的 8 个均为按需拉起的模态子窗口或置顶辅助窗口，各自持有模块级单例引用并在关闭时置回 `null`。所有窗口 MUST 使用一致的 `webPreferences`（同一 preload、`sandbox: false`），并遵循「开发用 `ELECTRON_RENDERER_URL`、生产用 `file://.../renderer/index.html` + hash」的统一页面加载逻辑。

自本变更起，用户可见的应用实例 SHALL 保持单例，且第二实例 **MUST NOT 丢弃自己的命令行参数**：它 SHALL 把 argv 转发给已在运行的首实例，由首实例据此决定行为（聚焦既有窗口、或按参数打开对应的界面），然后自身以正常退出码退出。

此前第二实例直接退出而不传递任何信息的行为不再满足要求——它使得「用某个 `--mode` 再次启动应用」这一操作无法生效。

#### Scenario: 无参或未知 mode 启动进入桌面 UI

- **WHEN** 主进程以无 `--mode` 参数、或以任何未被专门处理的 `--mode` 值启动
- **THEN** `switch` 落入 `default` 分支，设置 `globalThis.GEEKGEEKRUN_PROCESS_ROLE = 'ui'`、启动守护进程，并动态 import 调用 `openSettingWindow()` 启动完整桌面界面

#### Scenario: 子窗口按需拉起并复用单例

- **WHEN** 某个模态/辅助窗口被其 IPC 或 feature 包装函数触发
- **THEN** 主进程创建对应 `BrowserWindow` 并加载其专属 hash 路由（如 `#/llmConfig`、`#/cookieAssistant`），窗口关闭时把其模块级单例引用置回 `null`

#### Scenario: 第二实例转发参数而非丢弃

- **WHEN** 应用已在运行时，用户以带参数的命令行再次启动它
- **THEN** 首实例 SHALL 收到该 argv 并据此响应，第二实例 SHALL 以正常退出码退出

#### Scenario: 重复启动同一界面不新增进程

- **WHEN** 应用已在运行，用户再次以相同参数启动
- **THEN** 系统 SHALL 聚焦已有窗口，MUST NOT 派生新的应用进程
