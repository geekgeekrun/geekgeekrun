## Context

启动前的两项检查目前只能靠两条路径完成，而且都不可靠：

- 协议标记：UI 在用户点同意后写 `storage/ui-first-launch-notice-flag`，但 `storage/` 不在 `/api/config` 白名单里，MCP 读不到；
- 筛选条件：`boss.json` 在白名单内，但 `get_config` 只返回清单，MCP 读不到内容。

纯 MCP 客户端因此只能追问用户；有 shell 的客户端则按各自的约定读文件。两种做法的判定口径可能不一致，也无法在测试里断言「不泄漏凭据」。

## Goals / Non-Goals

**Goals:**

- Agent 能通过 MCP 只读地判断「协议是否同意」「筛选是否配置」；
- 返回值是**摘要**，不含配置全文、token、cookie、简历正文；
- 判定口径与配置页一致，并由单测固定；
- 纯 MCP 客户端与有 shell 的客户端得到同一结论。

**Non-Goals:**

- 不提供读取 `boss.json` 全文的工具（既有边界保持不变，`/api/config/:name` 仍是界面专用）；
- 不读取、不返回 `resumes.json` 或 `storage/` 下的凭据文件；
- 不做写类能力（填写筛选条件仍走应用界面，或用户显式使用 `update_config`）；
- 不改协议流程本身：协议窗口仍由应用弹出、标记仍由应用写入。

## Decisions

### D1：状态由守护进程计算，MCP 只做转发

MCP 的既有架构是「所有操作经守护进程 HTTP 端点」，不直接读文件或数据库。新增端点 `GET /api/startup-state` 让判定逻辑落在守护进程：

- 与 `ConfigService` 共用同一条读取路径（白名单、JSON 解析、运行时目录解析都复用）；
- 协议标记与 `boss.json` 在同一处读取，避免两处口径漂移；
- 未来 UI 需要「启动检查」时也能复用同一端点。

备选：MCP 直接读文件——会绕过 `ConfigService` 的白名单与错误处理，且与 `mcp-server` 不直连数据面的约定冲突。

### D2：摘要的形状以「判断 + 展示一句」为准

```json
{
  "agreementAccepted": true,
  "filters": {
    "configured": true,
    "cities": ["杭州"],
    "experience": ["3-5年"],
    "salary": {
      "configured": true,
      "types": [1],
      "calculateWay": 1,
      "unit": "K/月",
      "low": 20,
      "high": 40,
      "otherTypeRange": false
    },
    "jobNameRegex": "Java",
    "jobTypeRegex": "",
    "jobDescRegex": "",
    "promptConfigured": false,
    "blockCompanyRegex": "",
    "expectedCompanies": [],
    "combineFilterConfigured": false
  }
}
```

- `configured`：以上任意一项非空即 `true`（与配置页「筛选条件为空 = 不额外限制」的语义一致）。
- 薪资：`types` 为 `expectSalaryTypeList`（1=月薪 K、2=元/月、3=元/周、4=元/天、5=元/时，默认 `[1]`）；`calculateWay=2` 时单位为「万元/年」，否则「K/月」；`low/high` 取类型 1 的字段；其余计薪方式是否有区间用 `otherTypeRange` 表达。
- 不返回 `jobFilterLlmPrompt` 正文，只返回 `promptConfigured`。

### D3：协议标记以「文件存在」为准

UI 的 `isFirstLaunchNoticeApproveFlagExist()` 就是检查该文件是否存在；守护进程沿用同一判定（不解析内容）。这样不会因为版本号变化误判。

### D4：端点受全局令牌守卫保护

`AppModule` 的 `APP_GUARD` 已对所有端点生效；新端点不标 `@Public()`，因此与 `/api/config` 一样需要令牌。`/healthz` 是唯一免鉴权的例外。

## Risks / Trade-offs

- **[`boss.json` 损坏时端点 500]** → 与 `/api/config` 行为一致：解析失败即报错，由调用方如实告知用户，不伪造「未配置」。
- **[摘要字段随配置演进漂移]** → 字段清单集中在纯函数 `summarizeStartupState`，由单测覆盖；新增筛选字段时需要同时更新摘要与测试。
- **[只读工具仍可能泄漏公司名单]** → 这是用户自己填写的筛选条件，不属于凭据；`resumes.json` 与 `storage/` 不进入摘要。
