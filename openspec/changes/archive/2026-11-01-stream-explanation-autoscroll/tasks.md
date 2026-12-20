## 1. 弹窗交互

- [x] 1.1 「深度思考」与正文分别持有滚动元素 ref 与跟随标志；`scroll` 事件按「距底部 40px」更新跟随状态
- [x] 1.2 内容 watcher 在 `nextTick` 后按跟随状态滚动到底部；新一轮请求重置跟随
- [x] 1.3 用 `activeStream` 驱动正在接收增量的区域末尾渲染 `#66c5ac` 闪烁光标；成功/失败后隐藏
- [x] 1.4 scoped CSS：2px 宽、`#66c5ac`、`step-end` 闪烁；`<pre>` 内不引入多余空白

## 2. 测试

- [x] 2.1 组件单测：自动跟随、上滚暂停、回到底部恢复、两区域独立、光标位置与结束后隐藏。验证：13 条通过
- [x] 2.2 E2E：真实滚动区域自动跟随、上滚暂停、回到底部恢复；光标颜色与动画、结束后消失。验证：`auto-chat-config` 27/27 通过

## 3. 验收

- [x] 3.1 全量单测、覆盖率、`pnpm verify`、`verify:typecheck-ratchet` 通过。结果：176 文件 / 1746 用例，行覆盖率 84.09%；531 引用可解析；类型错误 114/114
- [x] 3.2 `build:unpack` 后 `auto-chat-config.spec.ts` 通过。结果：27/27（2.1m）
- [x] 3.3 `openspec validate stream-explanation-autoscroll --strict` 通过
