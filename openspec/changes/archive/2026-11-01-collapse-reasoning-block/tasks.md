## 1. 实现

- [x] 1.1 解读弹窗的深度思考块改为 `<details>/<summary>`，默认展开，点击可折叠；保留灰色引用样式
- [x] 1.2 `reasoning.trim()` 为空时不渲染整块

## 2. 验证

- [x] 2.1 组件单测：有内容时渲染 details/summary，纯空白不渲染。验证：5 条通过
- [x] 2.2 E2E：解读弹窗中点击 summary 折叠、再次点击展开；无 reasoning 时块不存在。验证：`auto-chat-config` 25/25 通过
- [x] 2.3 全量单测、覆盖率、`pnpm verify`、类型棘轮通过。结果：176 文件 / 1735 用例，行覆盖率 84.06%；531 引用可解析；类型错误 114/114
- [x] 2.4 `openspec validate collapse-reasoning-block --strict` 通过
