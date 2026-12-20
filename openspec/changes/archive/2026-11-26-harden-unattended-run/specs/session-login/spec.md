## MODIFIED Requirements

### Requirement: Cookie 失效的被动补救插件

系统 SHALL 提供 `CookieInvalidHandlePlugin`，它 MUST 仅在 Electron worker 路径（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`）注册，挂到 `cookieWillSet` 与 `userInfoResponse` 两个异步钩子上（`tapPromise`）；纯 CLI 路径 MUST 不注册本插件，且在无有效 Cookie 时直接 `process.exit`。`cookieWillSet` 处理 SHALL 在结构校验不通过时循环关浏览器、`loginWithCookieAssistant()` 弹窗登录、重读并回填 `cookies` 数组（原地清空后回填以保持引用）。`userInfoResponse` 处理 SHALL 在 `code !== 0` 时关浏览器、清空失效凭据、重新登录。

两处补救 SHALL 都给登录助手设定**等待上限**（10 分钟）：达到上限仍未完成时，系统 MUST 把这次补救按「登录失效」处理，而不是继续等待。上限的存在是为了让**无人值守**运行不会整夜挂在登录窗口上；它不是对用户操作的催促——上限之内用户仍可正常扫码。

#### Scenario: 结构不合法时循环补救

- **WHEN** `cookieWillSet` 触发且 `checkCookieListFormat(cookies)` 返回假
- **THEN** 系统 SHALL 关闭当前浏览器并弹窗登录，`sleep(2000)` 后重读 `boss-cookies.json` 再校验
- **AND** 一旦合法 SHALL 原地清空并回填 `cookies` 数组以保持引用不变

#### Scenario: 运行时失效时清空并重登

- **WHEN** `userInfoResponse` 的 `code !== 0`
- **THEN** 系统 SHALL 关闭浏览器、`writeStorageFile('boss-cookies.json', [])` 清空失效凭据并弹窗重新登录
- **AND** 登录成功后 SHALL `reject(new Error('THROW_FOR_RETRY'))` 使整个主循环带新凭据重跑

#### Scenario: 无人值守时登录助手到达等待上限

- **WHEN** 登录助手已拉起，等待上限（10 分钟）内没有用户操作使其结束
- **THEN** 系统 SHALL 结束该登录助手，并把这次补救按 `LOGIN_STATUS_INVALID` 终态收场
- **AND** MUST NOT 继续等待，也 MUST NOT 把该补救当作成功

#### Scenario: 用户取消补救

- **WHEN** 补救过程中 `loginWithCookieAssistant()` 抛出 `USER_CANCELLED_LOGIN`
- **THEN** 系统 SHALL 上报对应前置检查步骤为 `rejected` 并抛出 `LOGIN_STATUS_INVALID`
