## 1. 主进程

- [ ] 1.1 `onExplainFilters` 首次 6000、空回答后 8000 重试一次；仍为空时按 `finish_reason` / 是否有 reasoning 抛出 `EMPTY_EXPLANATION_LENGTH` / `EMPTY_EXPLANATION_REASONING_ONLY` / `EMPTY_EXPLANATION`
- [ ] 1.2 不把 `reasoning_content` 当作解读正文；保持白名单与只读语义

## 2. 界面与验证

- [ ] 2.1 解读弹窗把三个空回答错误码映射为可操作的中文提示
- [ ] 2.2 组件单测覆盖三种错误映射；既有请求失败/重试用例保持通过
- [ ] 2.3 全量单测、覆盖率、`pnpm verify`、类型棘轮通过
- [ ] 2.4 `openspec validate handle-empty-explanation --strict` 通过
