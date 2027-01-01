# appearance-theme Specification

## Purpose
为桌面 UI 定义统一的外观主题能力：支持明亮、暗色与跟随系统三种模式，持久化用户选择并在多窗口间同步，通过应用级语义设计 token 保持浅色模式原设计并适配 Element Plus 深色主题。

## Requirements

### Requirement: 外观模式选择、持久化与系统跟随

桌面 UI MUST 提供三种外观模式：明亮（`light`）、暗色（`dark`）与跟随系统（`system`）。当用户从未选择过、或存储中的值不是三者之一时，系统 SHALL 默认使用跟随系统模式。

用户手动选择的外观模式 MUST 持久化在渲染进程可共享的本地存储中，应用重启、页面重载或新开窗口后 MUST 保持该选择。处于跟随系统模式时，界面 SHALL 实时响应操作系统深浅色主题变化；处于手动明亮或暗色模式时，系统主题变化 MUST NOT 改变当前界面外观。

#### Scenario: 首次启动默认跟随系统

- **WHEN** 应用启动时本地存储中没有外观模式记录
- **THEN** 当前模式 SHALL 为 `system`，界面按操作系统深浅色设置应用明亮或暗色外观

#### Scenario: 手动选择暗色后重启仍生效

- **WHEN** 用户选择暗色模式后关闭并重新打开应用或重载页面
- **THEN** 界面 SHALL 直接以暗色模式呈现，即使用户操作系统当前为浅色主题

#### Scenario: 存储值非法时回退跟随系统

- **WHEN** 本地存储中的外观模式值缺失或不属于 `light`、`dark`、`system`
- **THEN** 系统 SHALL 回退为跟随系统模式，MUST NOT 因非法值导致渲染异常

#### Scenario: 跟随系统模式实时响应系统切换

- **WHEN** 当前模式为跟随系统，且操作系统在浅色与暗色之间切换
- **THEN** 界面 SHALL 自动切换到对应外观，无需用户手动操作

#### Scenario: 手动模式不受系统主题变化影响

- **WHEN** 用户手动选择明亮或暗色模式，随后操作系统深浅色主题发生变化
- **THEN** 当前界面外观 MUST 保持不变

### Requirement: 主题应用方式

应用 MUST 在挂载 Vue 应用之前完成外观主题初始化。解析结果为暗色时，根元素 `html` MUST 带有 `dark` 类名且 `color-scheme` 为 `dark`；解析结果为明亮时，根元素 MUST NOT 带有 `dark` 类名且 `color-scheme` 为 `light`。Element Plus 组件 SHALL 在 `html.dark` 下使用其暗色 CSS 变量，在浅色模式下使用默认浅色变量。

#### Scenario: 暗色模式应用根类名与配色方案

- **WHEN** 解析结果为暗色
- **THEN** `html` 元素 SHALL 具有 `dark` 类名，`color-scheme` SHALL 为 `dark`，Element Plus 组件呈现深色变量配色

#### Scenario: 明亮模式移除暗色标记

- **WHEN** 解析结果为明亮
- **THEN** `html` 元素 MUST NOT 带有 `dark` 类名，`color-scheme` SHALL 为 `light`，Element Plus 组件呈现默认浅色配色

### Requirement: 多窗口外观同步

同一应用的多个渲染窗口 MUST 共享外观模式选择。任一窗口修改外观模式后，其他已打开窗口 MUST 在不重载的情况下同步更新外观；新打开的窗口 MUST 读取并应用当前保存的模式。处于跟随系统模式的多个窗口 SHALL 都响应系统主题变化。

#### Scenario: 一个窗口切换后其他窗口同步

- **WHEN** 主窗口与另一个渲染窗口同时打开，用户在主窗口切换到暗色模式
- **THEN** 另一个窗口 SHALL 立即切换为暗色模式，无需重新加载

#### Scenario: 新窗口继承当前模式

- **WHEN** 用户已保存暗色模式，随后打开新的渲染窗口
- **THEN** 新窗口 SHALL 以暗色模式呈现，与已打开窗口一致

### Requirement: 外观设置入口与页面

左侧导航「全局设置」分组 MUST 提供「其他设置」入口，点击后进入主布局下的 `OtherSettings` 路由（标题为「其他设置」）。页面 MUST 展示「外观」分组与「暗色模式」设置项，提供“明亮 / 暗色 / 跟随系统”三个互斥选项，并反映当前保存的外观模式。用户切换选项后 MUST 立即生效并持久化。

#### Scenario: 从导航进入其他设置

- **WHEN** 用户点击左侧导航「全局设置」中的「其他设置」
- **THEN** 主窗口 SHALL 导航到 `#/main-layout/OtherSettings`，页面显示「外观 → 暗色模式」设置

#### Scenario: 设置页回显当前模式

- **WHEN** 用户此前已选择跟随系统并再次打开「其他设置」页面
- **THEN** 「跟随系统」选项 SHALL 处于选中状态

#### Scenario: 在设置页切换模式立即生效

- **WHEN** 用户在「暗色模式」单选组中点击「暗色」
- **THEN** 界面 SHALL 立即切换为暗色模式，本地存储 SHALL 记录 `dark`

### Requirement: 应用级语义设计 token 与浅色保真

项目 MUST 提供应用级语义设计 token（`--app-*`）承载随主题变化的颜色，并与 Element Plus 的 `--el-*` token 分层管理。每个语义 token 的浅色值 MUST 与引入暗色模式之前的设计色值一致；暗色值 SHALL 映射到 Element Plus 深色 token 或显式暗色值。组件中受主题影响的颜色 MUST 通过语义 token 获取，MUST NOT 直接写死仅适用于单一模式的色值；文字色在两种模式下 MUST 保持可读对比度。

#### Scenario: 浅色模式保持原有配色

- **WHEN** 界面处于明亮模式
- **THEN** 侧边栏渐变、导航激活态阴影、正文次要文字、重复行高亮、变更行高亮、边框与 footer 背景等色值 SHALL 与暗色模式引入前的原设计一致，MUST NOT 因使用 Element Plus 通用 token 而发生偏移

#### Scenario: 暗色模式使用深色 token

- **WHEN** 界面处于暗色模式
- **THEN** 上述语义 token SHALL 解析到对应的 Element Plus 深色 token 或显式暗色值，文字与背景保持足够对比度

#### Scenario: 新增页面遵循 token 约定

- **WHEN** 开发者为页面新增或修改受主题影响的文字、背景、边框、阴影颜色
- **THEN** 样式 SHALL 引用 `--app-*` 或语义一致的 `--el-*` token，MUST NOT 写死仅适用于浅色的十六进制色值

### Requirement: 适配范围与渐进补齐

先前版本中已存在的页面和组件 MUST 完成浅色与暗色适配，并满足浅色保真要求。新增页面 SHALL 遵循同一 token 规范；尚未完成完整暗色适配的新页面 MUST NOT 破坏全局主题切换，其适配工作 SHALL 按页面逐步补齐。

#### Scenario: 既有页面适配

- **WHEN** 用户在明亮与暗色模式之间切换并浏览先前版本已有的主窗口、配置页与工具页
- **THEN** 页面背景、文字、边框与高亮 SHALL 随模式切换且保持可读，浅色模式不出现配色回归

#### Scenario: 新页面渐进适配

- **WHEN** 后续新增页面尚未完成专门暗色走查
- **THEN** 该页面 MUST 使用项目 token 取色，已接入的主题变量 SHALL 正常生效，遗留适配项按任务清单逐步补齐
