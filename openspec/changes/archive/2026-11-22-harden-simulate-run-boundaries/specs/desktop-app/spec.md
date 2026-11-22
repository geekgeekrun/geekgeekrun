## ADDED Requirements

### Requirement: 模拟运行入口的启动前校验与运行态

「用当前配置模拟运行」在 AI 筛选模式下 SHALL 在启动 worker 之前完成两项交互：先校验可用的大语言模型配置，再提示本次运行会消耗真实模型额度。两项都通过后才启动 worker；用户取消或校验失败时 MUST NOT 启动 worker。

模型配置无效（`llm.json` 为空、缺少可用项或检查调用失败）时，界面 SHALL 弹窗说明并引导用户查看/修正模型配置；用户确认后 SHALL 打开 LLM 配置窗口，但 MUST NOT 在该窗口处理后自动继续本次模拟——用户需要重新点击入口（与「已读不回提醒器」的启动前校验一致）。额度确认 SHALL 同时提供「取消运行」与「我已了解额度会被消耗，请继续运行」，后者为 primary 按钮，且两个按钮之外的遮罩点击与 Esc 关闭 MUST NOT 生效。

字符串/正则筛选模式 MUST NOT 展示模型配置校验或额度确认弹窗。

#### Scenario: AI 模式确认后启动

- **WHEN** 用户以 AI 筛选模式点击「用当前配置模拟运行」，模型配置有效且用户点击「我已了解额度会被消耗，请继续运行」
- **THEN** 系统 SHALL 启动模拟 worker，MUST NOT 自动打开 mock 预览
- **AND** 用户在运行期间通过「测试筛选条件」打开预览时，预览 SHALL 进入只读评估进度形态（左下角容器不拦截点击、整体透明度 75%）

#### Scenario: 用户取消额度确认

- **WHEN** 额度确认弹窗出现后用户点击「取消运行」
- **THEN** 系统 MUST NOT 打开预览，MUST NOT 启动 worker

#### Scenario: 模型配置无效时引导配置

- **WHEN** 用户以 AI 筛选模式点击入口，且 `llm.json` 没有可用配置
- **THEN** 界面 SHALL 提示配置不存在或包含无效项，并提供查看并修正配置的选择
- **AND** 用户确认后 SHALL 打开 LLM 配置窗口
- **AND** MUST NOT 自动继续本次模拟运行

#### Scenario: 配置检查异常

- **WHEN** 检查模型配置时发生非「无可用配置」的异常
- **THEN** 界面 SHALL 提示检查未通过
- **AND** MUST NOT 启动 worker

#### Scenario: 正则模式不弹确认

- **WHEN** 用户以字符串/正则筛选模式点击入口
- **THEN** 系统 MUST NOT 展示模型配置校验或额度确认弹窗
- **AND** SHALL 直接启动模拟运行
