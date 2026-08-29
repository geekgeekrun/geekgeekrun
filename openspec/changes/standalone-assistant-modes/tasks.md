## 0. 改造前的清点

- [ ] 0.1 把三个 worker 入口里 7 处 `dialog.showMessageBox` 的**实际参数**列成表（type / message / detail / buttons / 是否需要回值），作为 `messageBox` 模式的需求清单（design 风险项：先列表再实现，不要先写通用弹窗再适配）
- [ ] 0.2 清点 5 处就地建窗调用（`configWithBrowserAssistant` ×3、`loginWithCookieAssistant` ×2）及其调用上下文
- [ ] 0.3 从 `initIpc()` 的 40 个 handler 中圈出与助手相关的约 15 个，划定本变更的拆分边界（design D6：只拆助手部分）

## 1. `messageBox` 模式（最小可验证的一块）

- [ ] 1.1 新增 `--mode=messageBox` 的窗口工厂与渲染页；选项经**临时文件**传入而非命令行参数（design D3：detail 可能含换行与引号，命令行转义跨平台行为不同）
- [ ] 1.2 覆盖 0.1 清单中的全部选项组合，回传用户选择
- [ ] 1.3 单测：选项序列化往返（type / message / detail / buttons 语义不变）
- [ ] 1.4 可独立启动验证：不带主窗口直接起 `--mode=messageBox`，窗口正常出现、关闭后进程退出

## 2. 界面请求端点

- [ ] 2.1 `packages/daemon` 实现 `POST /api/ui-requests`：派生指定界面模式，**请求挂起直到界面进程结束**
- [ ] 2.2 派生出的界面进程 owner 设为发起请求的 task，纳入 P2 的归属与清理（design D1）
- [ ] 2.3 双向孤儿处置：界面进程异常结束 → 请求以失败返回；请求方先消失 → 结束请求并关闭界面进程
- [ ] 2.4 **不设固定超时**，由双向孤儿处置收敛（design 风险项：固定超时要么掐断用户操作，要么异常时堆积）
- [ ] 2.5 集成测试：请求挂起直到界面进程退出，用户选择原样返回
- [ ] 2.6 集成测试：强杀请求方 worker → 它唤起的界面进程一并退出，不留孤儿窗口
- [ ] 2.7 集成测试：界面进程还开着时 worker 先退出 → 挂起请求被明确收尾，窗口关闭

## 3. 替换 worker 的弹窗（每替换一处就看依赖是否减少）

- [ ] 3.1 `LAUNCH_BOSS_SITE` 的 1 处 `dialog` 改为界面请求
- [ ] 3.2 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN` 的 2 处 `dialog` 改为界面请求
- [ ] 3.3 `READ_NO_REPLY_AUTO_REMINDER_MAIN` 的 4 处 `dialog` 改为界面请求
- [ ] 3.4 三处 `app.exit(code)` 改为 `process.exit()`（退出原因上报由 P3 负责，此处只去 Electron 化）

## 4. 助手 IPC 拆分与独立模式

- [ ] 4.1 每个助手拆成 `features/<name>/{window,ipc,standalone}.ts`
- [ ] 4.2 `registerXxxIpc()` **幂等**：先 `removeHandler` 再 `handle`，窗口 `closed` 时注销（design D4）
- [ ] 4.3 单测：同一 channel 连续注册两次不抛 `Attempted to register a second handler`
- [ ] 4.4 `parent` / `modal` 改为可选（对齐 `cookieAssistantWindow.ts` 已有的 `modal: !!parent` 先例）；`common-job-condition.ts` 等硬依赖 `mainWindow!` 的逐个解开
- [ ] 4.5 `main/index.ts` 新增五个助手模式 + `messageBox` 的分发；独立模式**不打开设置主窗口**
- [ ] 4.6 独立模式显式设置窗口位置与 `show` 时机，不依赖父窗口默认行为（design 风险项：三平台表现不同）
- [ ] 4.7 结果回传两条路：发起方随挂起请求取得；主界面经事件广播刷新

## 5. 替换就地建窗并摘除 Electron 样板（不可逆点，单独提交）

- [ ] 5.1 `configWithBrowserAssistant()` 的 3 处调用改为界面请求
- [ ] 5.2 `loginWithCookieAssistant()` 的 2 处调用改为界面请求
- [ ] 5.3 摘除三个 worker 入口的 `app.whenReady()` / `window-all-closed` preventDefault / `initPublicIpc()` 样板
- [ ] 5.4 摘除 `import { app, dialog } from 'electron'`

## 6. 静态断言与验收

- [ ] 6.1 新增静态断言：扫描三个 worker 入口及其**传递依赖**，出现 `from 'electron'` 即失败（design D5——只查入口文件会被一层 import 绕过去；这条同时是 P6 的准入条件）
- [ ] 6.2 E2E：`--mode=cookieAssistant` 独立启动 → 只出该窗口、无主窗；关窗后进程退出
- [ ] 6.3 E2E：再次以同 mode 启动 → 不新增进程，原窗口获得焦点（依赖 P2 的 argv 转发）
- [ ] 6.4 E2E：构造「无可用浏览器」→ 弹出的是独立 `messageBox` 进程，worker 自身不创建任何窗口
- [ ] 6.5 E2E：cookie 失效路径下弹出独立 cookie 助手进程；保存后 worker 拿到结果继续运行
- [ ] 6.6 现有 E2E 全绿，跑完无残留进程
- [ ] 6.7 手工验证：五个助手逐个独立启动、保存、关窗，行为与随主窗口打开时一致

## 7. 收尾

- [ ] 7.1 `openspec validate standalone-assistant-modes --strict` 通过
- [ ] 7.2 确认 P6 的准入条件（6.1 的静态断言）已绿
- [ ] 7.3 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P5 行标注对应的变更名
