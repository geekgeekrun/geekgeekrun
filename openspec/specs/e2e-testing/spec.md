# e2e-testing Specification

## Purpose
以 Playwright 驱动打包后的桌面应用，端到端验证不依赖 BOSS 直聘的 UI 流程：窗口能否起来、交互是否生效、本地状态是否按预期落盘。它守的是单测覆盖不到的那一层——Electron 窗口、进程编排与真实构建产物。

## Requirements

### Requirement: Playwright + Electron 端到端测试框架

项目 SHALL 使用 **Playwright**（`@playwright/test`）作为 E2E 框架，经其 Electron 支持（`_electron.launch`）启动打包/构建后的应用进行测试。根 `package.json` MUST 提供 `test:e2e` 脚本。E2E 测试 MUST 不依赖 BOSS 直聘真实站点、不触发真实登录/开聊/爬取。

启动目标 SHALL 由测试工装**按当前平台自动定位打包产物**，MUST NOT 假定与 CPU 架构无关的固定目录名——打包工具在不同架构下产出的目录名不同，写死一份清单必然在某些机器上落空。系统 SHALL 同时保留一个显式覆盖入口，供产物位于非常规路径时使用。

当打包产物无法定位而退化为其它启动方式时，工装 MUST 发出**显著告警**，说明该模式下主窗口很可能不会出现、依赖窗口的用例会逐个超时，以及补救办法。MUST NOT 静默退化——静默退化的表现是整套用例逐个超时后全红，而报错信息完全指向错误的方向，排查成本远高于直接说明原因。

#### Scenario: 启动 Electron 应用并断言主窗口

- **WHEN** 执行 `pnpm test:e2e`
- **THEN** Playwright 通过 `_electron.launch` 启动应用
- **AND** 主窗口成功创建、渲染进程加载完成、无致命启动错误

#### Scenario: 在不同 CPU 架构上都能定位到打包产物

- **WHEN** 在任一受支持平台与架构上完成打包后执行 E2E
- **THEN** 工装 SHALL 定位到该平台的打包可执行文件，无需人工设置任何环境变量

#### Scenario: 定位失败时显著告警而非静默退化

- **WHEN** 找不到任何打包产物
- **THEN** 工装 SHALL 打印醒目告警，指出退化模式的后果与补救办法（先出打包产物，或经显式覆盖入口指定路径）

### Requirement: 覆盖非 BOSS 依赖的 UI 流程

E2E 用例 SHALL 覆盖不依赖 BOSS 直聘的 UI 窗口与流程，至少包括：应用启动与主窗口渲染、设置窗口、LLM 配置窗口（含配置校验/保存）、目标公司名单编辑、首次启动提示、cookie 助手窗口外壳（不进行真实登录）。用例 SHALL 断言页面渲染、关键交互与本地状态变化，而非真实远端结果。依赖真实 BOSS 交互的主流程（自动开聊、已读不回提醒的实际运行）MUST NOT 纳入 E2E。

#### Scenario: LLM 配置窗口交互

- **WHEN** 打开 LLM 配置窗口并填写/保存配置
- **THEN** 校验逻辑按规则响应（如非法 endpoint 提示、合法配置可保存）
- **AND** 配置写入被断言（写入隔离的测试运行时目录）

#### Scenario: 排除真实 BOSS 流程

- **WHEN** 设计 E2E 用例集
- **THEN** 不包含触发真实登录、自动开聊、已读不回实际运行的用例

### Requirement: E2E 运行时隔离

E2E 测试 SHALL 将应用的运行时目录（默认 `~/.geekgeekrun`）重定向到临时/测试专用目录，MUST NOT 读写用户真实配置、存储或数据库。测试结束后 MUST 清理该临时目录。

#### Scenario: 运行时目录隔离

- **WHEN** E2E 启动应用
- **THEN** 应用使用测试专用运行时目录（经环境变量/参数注入）
- **AND** 用户真实 `~/.geekgeekrun` 不被读写，测试结束后临时目录被清理
