## ADDED Requirements

### Requirement: mainLoop hook 接口契约完整性

凡调用 `mainLoop(hooks)` 的宿主（CLI 入口 `run-core-of-geek-auto-start-chat-with-boss/main.mjs` 与 UI worker `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`）SHALL 在其 `hooks` 对象中提供 `mainLoop` 所触发、以及所注册插件（如 `SqlitePlugin`）所 tap 的**全部** hook。其中 `jobDetailIsGetFromRecommendList`（`AsyncSeriesHook(['userInfo'])`）与 `jobMarkedAsNotSuit`（`AsyncSeriesHook(['positionInfoDetail', 'markDetail'])`）属必备接口：前者被 `mainLoop` 以可选链 `?.promise` 调用、被 `SqlitePlugin` 以 `tapPromise` 注册；后者被 `mainLoop` 以无可选链的 `.promise` 在多处调用、同样被 `SqlitePlugin` 以 `tapPromise` 注册。宿主注册插件（`plugin.apply(hooks)`）时 MUST NOT 因缺失 hook 而抛出 `TypeError`。

#### Scenario: CLI 注册持久化插件不崩溃

- **WHEN** CLI 入口在 `mainLoop` 之前调用 `initPlugins(hooks)` → `SqlitePlugin.apply(hooks)`
- **THEN** `hooks.jobDetailIsGetFromRecommendList` 与 `hooks.jobMarkedAsNotSuit` 均已定义
- **AND** 插件对二者的 `tapPromise` 注册成功、不抛 `TypeError`，流程正常进入 `mainLoop`

#### Scenario: 标记不合适事件在无可选链调用下安全触发

- **WHEN** `mainLoop` 运行至以无可选链的 `hooks.jobMarkedAsNotSuit.promise(...)` 触发「标记不合适」事件
- **THEN** 因宿主已定义该 hook，调用正常执行并驱动已注册的插件回调（如 SqlitePlugin 落库）

#### Scenario: 宿主 hook 集与 mainLoop 契约一致

- **WHEN** 新增或修改一个调用 `mainLoop` 的宿主
- **THEN** 该宿主 SHALL 定义 `mainLoop` 所触发及其注册插件所消费的全部 hook，缺一不可
