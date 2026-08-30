## MODIFIED Requirements

### Requirement: UI 主进程 ↔ 渲染进程 IPC 与守护广播转发桥

渲染进程 SHALL 通过预加载脚本用 `contextBridge.exposeInMainWorld` 暴露的 `window.electron`（`@electron-toolkit/preload` 的 `electronAPI`）与主进程通信，`window.electron.ipcRenderer.invoke/on` 为控制面通道。主进程 SHALL 用 `initPublicIpc()` 注册与角色无关的公共通道，并在设置窗口就绪后追加 `initIpc()` 注册进程管理通道（`run-geek-auto-start-chat-with-boss`、`stop-geek-auto-start-chat-with-boss`、`get-task-manager-list`、`stop-task` 等）。主进程 MUST 把守护进程到达的广播转推给界面，并在设置窗口启动时把自己登记为 GUI 客户端。

自本变更起，主进程 MUST NOT 再承担**数据查询**的中转：数据读取由渲染层经客户端 SDK 直连守护进程完成（见 `daemon-service`）。预加载脚本 SHALL 向渲染层注入守护进程的访问端点与令牌；渲染层 MUST NOT 自行读取锁文件——发现服务地址是主进程的职责。

#### Scenario: 渲染进程发起启动任务

- **WHEN** 渲染进程 `ipcRenderer.invoke('run-geek-auto-start-chat-with-boss')`
- **THEN** 主进程 SHALL 调用 `runCommon({mode:'geekAutoStartWithBossMain'})` 向守护进程发起启动，并把任务消息与退出事件转发给渲染进程

#### Scenario: 停止任务经 worker-exited 后发送 stop-worker

- **WHEN** 渲染进程调用 `stop-geek-auto-start-chat-with-boss`
- **THEN** 主进程 SHALL 等任务退出事件后向守护进程发起停止，并正确解绑监听器

#### Scenario: 数据查询不经主进程

- **WHEN** 渲染层需要展示开聊记录、职位库等数据
- **THEN** 它 SHALL 经客户端 SDK 直接请求守护进程，主进程 MUST NOT 出现在该调用链上

## REMOVED Requirements

### Requirement: UI 只读数据库的 worker_threads 通道

**Reason**: 该通道的请求—响应配对（`_uuid`）与守护进程侧的 `_callbackUuid` 完全同构，只是把载体换成了 `MessagePort`——同一套语义在仓库里被手写了两遍。改走 HTTP 后，请求—响应由协议本身提供，通道、线程与配对表一并成为冗余。同时它是「同一个数据库文件被多方独立打开」的其中一方，移除它是收敛数据库访问的第一步。

**Migration**: 全部查询改为请求守护进程的数据查询端点（见 `daemon-service`），返回结构与分页语义逐字段保持不变。该通道中唯一的写入项（启动任务前创建并取得运行记录标识）一并由守护进程承担。渲染层经客户端 SDK 直连，主进程不再中转。移除前 MUST 先以同一份数据库内容比对新旧两条通道的结果，确认逐字段一致。
