## ADDED Requirements

### Requirement: 从正则配置生成 Prompt 时用意图描述

系统把正则/字符串表单转成自然语言 Prompt 时 SHALL 优先表达条件的意图，而不是原样展示
正则：

- 纯字面量的 `A|B|C` SHALL 写成「职位名称包含「A、B、C」」这类描述；
- BOSS 枚举名称拼出的 `^(?:A|B|C)$` SHALL 写成「职位类型包括「A、B、C」」；
- `^(?!.*(A|B))` 形式的排除 SHALL 写成「职位描述不能包含「A、B」」；
- 无法确定性改写的正则（分组、锚点组合、多种断言混用等）SHALL 保留原文
  「需匹配 /…/」，MUST NOT 猜测语义；
- 职位类型列表存在最近共同祖分类时，Prompt SHALL 先写「职位方向：X」，再列具体条件；
  没有共同祖先时 MUST NOT 编造方向。
- 改写 MUST 与正则原意等价，MUST NOT 增删任何筛选条件；「AI 润色」入口保持不变。

#### Scenario: 枚举职位类型写成方向与类型列表

- **WHEN** 职位类型正则是 `^(?:招聘|HRBP|人力资源|猎头顾问)$`
- **THEN** Prompt SHALL 包含「职位方向：人力资源」
- **AND** SHALL 包含「职位类型包括「招聘、HRBP、人力资源、猎头顾问」」
- **AND** MUST NOT 出现 `^(?:` 这样的正则写法

#### Scenario: 名称交替写成包含关系

- **WHEN** 职位名称正则是 `招聘|人才引进|Recruit|人力资源|HR`
- **THEN** Prompt SHALL 写成「职位名称包含「招聘、人才引进、Recruit、人力资源、HR」」

#### Scenario: 排除正则写成不能包含

- **WHEN** 职位描述正则是 `^(?!.*(外包|驻场))`
- **THEN** Prompt SHALL 写成「职位描述不能包含「外包、驻场」」

#### Scenario: 复杂正则保留原文

- **WHEN** 职位描述正则是 `^(?=.*微服务)(?!.*外包)`
- **THEN** Prompt SHALL 保留「职位描述需匹配 /^(?=.*微服务)(?!.*外包)/」
- **AND** MUST NOT 拆成自动猜测的自然语言条件

#### Scenario: 无共同方向时不编造

- **WHEN** 职位类型同时包含「招聘」与「前端开发工程师」
- **THEN** Prompt MUST NOT 写出「职位方向：…」
- **AND** SHALL 直接列出职位类型名称
