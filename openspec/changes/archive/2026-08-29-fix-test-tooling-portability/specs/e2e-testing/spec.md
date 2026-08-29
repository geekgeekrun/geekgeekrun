## MODIFIED Requirements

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
