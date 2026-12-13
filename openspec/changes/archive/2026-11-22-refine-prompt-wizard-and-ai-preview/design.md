## Context

见 `proposal.md - Why`。与设计相关的现状约束：

- 向导原先渲染在配置页的 `el-dialog` 里；现在由主进程 `openPromptWizardWindow()` 创建独立
  BrowserWindow（内容区 1000×640、`resizable:false`、`modal:true`、以调用方为 parent），
  页面 `#/promptWizard` 经 `prompt-wizard:get-params / finish / cancel` 三个 IPC 通信，
  主进程用 Promise 把窗口生命周期暴露给 `PromptAuthoringPanel`。
- 向导的取值逻辑集中在 `PromptWizardPanel.vue`：经验类型已从 `expKind` 单值改为 `expKinds`
  数组 + `expNoFilter`；`filter-prompt-builder.mjs` 的 `formatWizardWorkExpText` 同时接受
  数组与旧的单值（兼容既有调用方）。
- AI 评估入口、卡片与详情都在 mock 预览页：`PageJobsMain.vue`（卡片、浮窗、确认弹窗）与
  `JobDetail.vue`（详情 AI 区块）；服务端 `ai-filter-verification.mjs` 在任务状态里提供
  `useCache` 与 `pendingJobIds`。
- `add-ai-filter-verification` 的缓存开关与数据源要求已由 `c8d388fa` 回写；本变更不重复。

## Goals / Non-Goals

**Goals:**

- 规范与当前实现对齐：向导的窗口形态、步骤顺序、工作经验多选与实习联动、活跃度初值。
- AI 评估的入口位置、卡片信息层级与详情标签结构有明确要求，后续改动不必靠读代码猜。
- 规则预览表只呈现实际生效的计薪方式，字段名带工作类型，避免误读。

**Non-Goals:**

- 不改 AI 判定口径（KI-35 的区间语义已由 `fix-ai-salary-interval-semantics` 负责）。
- 不改缓存表结构、容量、TTL 与 LRU 规则。
- 不改自动开聊脚本的 DOM 契约（`.c-expect-select`、`.job-detail-box` 等保持不变）。
- 不覆盖 mock 站点纯视觉项（配色、footer 高度、字段列宽），这些只记录在实现提交里。

## Decisions

### D1：向导用独立模态窗口，而不是继续用页面内对话框

配置页本身是可滚动、带侧栏的长表单，向导内容又需要固定高度内部滚动；嵌在对话框里时还要额外处理
遮罩/Esc 关闭、`updateLabelWidth` 循环等约束。独立窗口把这两类问题切开：

- 主进程创建 `modal: true` 且带 `parent` 的 BrowserWindow，Windows 上父窗口自动禁用；
- 固定内容区 1000×640、`resizable:false`，`useContentSize:true` 保证内容高度就是 640；
- 生命周期用 Promise：完成返回结构化条件，取消/关窗返回 `null`；窗口已存在时复用同一个 Promise。

备选方案「继续用 el-dialog、只把高度固定」被否决：无法可靠地在配置页滚动容器里保持固定高度，
且遮罩/Esc 规则容易回退。

### D2：工作经验改为多选，但「不筛选」仍是显式状态

工作经验允许「实习 + 应届」「经验不限 + 输入年限」这类组合，所以用 `expKinds` 数组；「不筛选」
用一个独立复选框 `expNoFilter` 表达——它与「什么都没选」同义（都不产生经验条件），但需要显式隐藏
其余控件，避免用户误以为还能组合。勾选时连同分割线与「将描述为」一起隐藏，是因为下方没有可选内容。

「输入年限」0-0 视为无效值：`effectiveExpKinds` 会过滤掉它，描述与「不合适处理」的经验条件
都不再出现；只填一侧时仍按 N 年以上 / N 年以内描述。

### D3：实习与计薪方式的联动放在向导内，而不是配置页

「实习」是经验维度的选择，但其职位几乎都按日计薪。勾选实习后，向导直接把
「实习 / 兼职 - 按日计薪（元/天）」加入 `salaryTypeList` 并禁用该复选框；取消勾选实习后
解除禁用（已勾选的保留）。配置页维持原有的自由勾选，不引入隐式约束。

### D4：AI 评估入口用左下角浮窗

浮窗 `position: fixed`、可折叠为一行标题，保证滚动时始终可操作，又不遮挡列表/详情内容。
折叠状态不持久化——向导窗口本身长期存在，折叠只是临时避让。

### D5：卡片与详情的信息分层

- 卡片只回答「会不会投递」：`AI匹配度：N%` + 与正则模式相同的处置标签（开聊 / 标注不合适 /
  跳过、是否查看详情），不铺开见解与原因；
- 详情展示判定细节：见解、原因、匹配度、可展开的深度思考；不通过拆成
  「AI 不通过」+ 原因标签，避免「AI 不通过（经验）」这种把结论与原因糅在一个标签里的写法；
- 通过时只显示「AI 通过」，分数由「AI匹配度」一行承担，避免同一分数出现两次。

### D6：缓存与进行中状态的展示边界

任务状态由服务端给出 `useCache` 与 `pendingJobIds`：未勾选「使用缓存结果」时，待判定职位即使
已有缓存结果也显示「AI正在评估」；勾选缓存且已有缓存结果的职位只展示缓存结果，不显示进行中标签——
那只是复用缓存，不是新的评估。

### D7：规则预览表按计薪方式收敛

预览表的行来自模型返回的完整字段集合；未勾选的计薪方式即使带值也不应对用户展示，否则会误以为
这些条件会被应用。字段名统一加「全职工作 / 兼职工作 / 兼职/实习工作」前缀，行含义不依赖记忆
BOSS 的计薪方式分类。

## Risks / Trade-offs

- **模态窗口影响自动化**：预览/模拟运行使用的是独立浏览器，不经过主窗口；向导窗口的模态只影响
  主窗口，不影响 worker。E2E 已覆盖窗口高度、模态、取消与完成返回。
- **多选工作经验改变 Prompt 描述**：`formatWizardWorkExpText` 对数组按选择顺序拼接；只选一项时
  与旧输出一致，多选时是新增能力。`filter-prompt-builder.test.mjs` 保留旧单值用例。
- **浮窗遮挡**：浮窗会覆盖列表左下角的部分卡片；折叠功能与半透明面板是缓解手段，位置如需调整
  只改 CSS，不影响契约。
- **两套 delta 的归档顺序**：`add-prompt-and-filter-tooling` 与 `add-ai-filter-verification` 仍是
  活跃变更，其 delta 中与本文冲突的句子（步骤顺序、工作经验单选、入口位置）必须在归档前改正，
  否则主 spec 会重新写入旧形态。

## Migration Plan

1. 本文档合入后，先把 `add-prompt-and-filter-tooling` 的 `Prompt 生成向导` 要求按本变更改正
   （步骤顺序、多选、「不筛选」语义、实习联动、活跃度初值），再归档该变更。
2. 同理，把 `add-ai-filter-verification` 的入口位置（列表上方 → 左下角浮窗）与卡片/详情展示
   改正后再归档；其缓存开关与取数顺序部分已由 `c8d388fa` 完成，不要重复改。
3. 两份旧变更归档后，归档本变更，使其 ADDED 要求落入主 spec；若中途发现冲突，先 rebase 本变更
   的 delta。
4. 回滚：本变更不改变运行时数据与接口，回滚代码提交即可；要求文本可单独回滚。
