## ADDED Requirements

### Requirement: Windows 安装器预卸载命令（--uninstall）

桌面主进程 SHALL 识别无值的 `--uninstall` 命令行开关，并在任何窗口、单实例锁、守护进程与
`--mode` 分发之前处理它。该进程 MUST NOT 创建界面、MUST NOT 参与单实例锁、MUST NOT 拉起守护进程。
它 SHALL 先以 `taskkill /IM geekgeekrun.exe /FI "PID ne <当前PID>"`（不带 `/F`）请求所有其它同映像名进程
优雅退出，等待 5 秒，再以 `taskkill /F /IM geekgeekrun.exe` 强制结束所有残留进程；强制步骤会同时结束
`--uninstall` 自身。
命令结束（或强制步骤未能结束自身）后，进程 MUST 以退出码 0 退出。

该命令 SHALL 只在 Windows 上执行停止动作；其它平台 SHALL 记录并直接退出，MUST NOT 执行 `taskkill`。
`--uninstall` 进程 MUST NOT 删除任何文件、注册表项或用户数据——文件与数据删除仍由 NSIS 卸载器负责。

#### Scenario: 安装器在删除前调用 --uninstall

- **WHEN** NSIS 卸载器在删除任何文件之前运行 `geekgeekrun.exe --uninstall`
- **THEN** 该进程不创建窗口、不抢单实例锁，先执行一次不带 `/F` 的 `taskkill /IM geekgeekrun.exe /FI "PID ne <当前PID>"`
- **AND** 等待 5 秒后执行 `taskkill /F /IM geekgeekrun.exe`，结束所有同名进程（含自身）
- **AND** 它不删除任何程序文件、注册表项或用户数据

#### Scenario: 非 Windows 平台

- **WHEN** 在非 Windows 平台以 `--uninstall` 启动
- **THEN** 进程不执行 `taskkill`，记录后直接退出

#### Scenario: 普通启动不受影响

- **WHEN** 不带 `--uninstall` 启动（含带 `--mode` 的独立助手模式）
- **THEN** 现有的 `--mode` 分发、单实例、窗口创建与守护进程启动行为不变
