> 说明：这条不变量是先在实现里修掉（`106e7cad`、`35f54d7f`）后补的规范，因此任务在提案时
> 已全部完成；提交号记录在每条任务后，便于回溯。

## 1. 模态框关闭属性

- [x] 1.1 全部 15 个 `<el-dialog>` / `<el-drawer>` 显式声明 `:close-on-click-modal="false"` 与 `:close-on-press-escape="false"`：Prompt 向导/预览/正则生成/规则预览、筛选解读、职位类型选择、城市选择器、职位历史、三类记录抽屉、筛选条件抽屉。`RunningOverlay` 原本已声明，保持不变。提交：`106e7cad`、`35f54d7f`
- [x] 1.2 逐个核对现有交互：关闭均来自标题栏/「取消 / 关闭」按钮或 `v-model`，没有依赖遮罩或 Esc 的隐式关闭，不需要例外清单

## 2. MessageBox

- [x] 2.1 全部 7 处 `ElMessageBox.confirm` 在选项里声明 `closeOnClickModal: false` 与 `closeOnPressEscape: false`（历史/收藏删除、浏览器下载失败、简历无效、提示词模板、简历内容不足 ×2、简历保存）。提交：`106e7cad`、`35f54d7f`

## 3. 防回退与文档

- [x] 3.1 新增 `packages/ui/src/main/utils/modal-overlay-close.test.ts`：解析 Vue 模板检查 dialog/drawer 的两个属性，并按文件统计 MessageBox 调用与两个选项的数量；缺失即失败
- [x] 3.2 `auto-chat-config.spec.ts` 增加「点击遮罩或按 Esc 都不会关闭对话框」：真实点击遮罩与按 Esc 后断言向导仍可见。提交：`8312c37f`
- [x] 3.3 `CLAUDE.md` 的前端模板与 E2E 硬规则写入「禁止点击遮罩或按 Esc 关闭」，并注明静态扫描位置。提交：`35f54d7f`

## 4. 配置页文案

- [x] 4.1 筛选项「期望职位信息」改为「期望职位」，同步 `FILTER_LABELS`、状态圆点 label 与 E2E 断言。提交：`328b1a4c`

## 5. 验证

- [x] 5.1 `openspec validate harden-modal-dismissal --strict` 通过
- [x] 5.2 静态扫描 2 passed；受影响单测 174 passed；`pnpm verify:typecheck-ratchet` 114 = 基线；`pnpm verify` 通过
- [x] 5.3 Windows 本机 `build:unpack` 后目标 E2E 1 passed（`-g "点击遮罩或按 Esc"`）
