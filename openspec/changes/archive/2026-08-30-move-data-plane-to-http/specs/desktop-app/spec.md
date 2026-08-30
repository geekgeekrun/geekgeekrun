## MODIFIED Requirements

### Requirement: Pinia 轮询状态与渲染-主进程通信

渲染进程的全局状态 MUST 极简，仅 `store/index.ts` 中两个用 setup 语法定义的轮询型 store：`useUpdateStore` 持有 `availableNewRelease`，创建即查一次并每 900 秒周期刷新（失败静默兜底 `null`）；`useTaskManagerStore` 持有 `runningTasks`，以节流后的任务列表查询每 2 秒轮询一次。两个 store MUST 在工厂函数体内直接副作用式自启轮询（首次 `useXxxStore()` 即开始）。跨组件但不经主进程的事件 MUST 走 `mittBus`（mitt 单例），跨页面共享状态走 Pinia。

渲染进程与主进程之间 SHALL 继续使用 `electron.ipcRenderer` 的三类原语（`invoke` / `send` / `on`）承载**控制面**通信——启动与停止任务、打开助手窗口、检查更新等。

自本变更起，**数据面不再经主进程**：数据库查询 SHALL 由渲染层经客户端 SDK 直接请求守护进程（见 `daemon-service`）。渲染层 MUST 从预加载脚本注入的配置中取得访问端点与令牌，MUST NOT 自行读取锁文件或猜测端口。

#### Scenario: 更新状态轮询驱动主壳提示

- **WHEN** 主壳首次实例化 `useUpdateStore()`
- **THEN** store 立即拉取新版本并每 900 秒刷新，主壳左下角据 `availableNewRelease` 展示「最新版本」与下载/更新按钮

#### Scenario: 运行任务列表节流轮询

- **WHEN** 主壳实例化 `useTaskManagerStore()`
- **THEN** store 以节流后的任务列表查询每 2 秒轮询 `runningTasks`，供 `RunningOverlay`、任务管理列表与两大配置页判断是否有同名任务在跑

#### Scenario: 数据页经 SDK 直连守护进程

- **WHEN** 用户打开开聊记录、职位库、公司库或 BOSS 库页面
- **THEN** 该页 SHALL 经客户端 SDK 向守护进程发起查询，其分页与排序表现 SHALL 与本变更前一致
