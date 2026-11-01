## 1. 实现

- [ ] 1.1 解读弹窗的深度思考块改为 `<details>/<summary>`，默认展开，点击可折叠；保留灰色引用样式
- [ ] 1.2 `reasoning.trim()` 为空时不渲染整块

## 2. 验证

- [ ] 2.1 组件单测：有内容时渲染 details/summary，纯空白不渲染
- [ ] 2.2 E2E：解读弹窗中点击 summary 折叠、再次点击展开；无 reasoning 时块不存在
- [ ] 2.3 全量单测、覆盖率、`pnpm verify`、类型棘轮通过
- [ ] 2.4 `openspec validate collapse-reasoning-block --strict` 通过
