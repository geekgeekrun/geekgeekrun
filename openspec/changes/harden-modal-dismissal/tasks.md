> 说明：这条不变量是先在实现里修掉（`106e7cad`、`35f54d7f`）后补的规范，不变量已由
> `2026-11-22-add-modal-close-guard` 归档。本变更只做收尾，提交号记录在每条任务后，便于回溯。

## 1. 规范去重与收紧

- [x] 1.1 把 `desktop-app` 的 delta 由「新增渲染进程模态框的关闭方式」改为对既有 requirement
  「渲染层模态框的关闭守卫」的 MODIFIED：整块重写原文，只增量补静态扫描的失败语义与
  scenario「新增模态框被静态扫描拦住」。不再产生第二条同义要求。
- [x] 1.2 `proposal.md` 的 Why / What Changes / Modified Capabilities 与 `design.md`（D4、D5、
  Context 计数 15 → 14）同步改写，说明本变更建立在已归档变更之上。

## 2. 关闭属性与静态扫描（已在 106e7cad / 35f54d7f 落地）

- [x] 2.1 全部 14 个 `<el-dialog>` / `<el-drawer>` 显式声明 `:close-on-click-modal="false"` 与
  `:close-on-press-escape="false"`（向导改为独立窗口后少一个）。
- [x] 2.2 全部 7 处 `ElMessageBox.confirm` 在选项里声明 `closeOnClickModal: false` 与
  `closeOnPressEscape: false`。
- [x] 2.3 `packages/ui/src/main/utils/modal-overlay-close.test.ts` 同时覆盖模板属性与
  MessageBox 选项计数；缺失即失败。

## 3. E2E 回归

- [x] 3.1 在职位类型选择对话框（仍是 `el-dialog`）上补回「点击遮罩不关闭 / 按 Esc 不关闭 /
  点取消正常关闭」：原用例随向导改独立窗口（`6274986c`）删除后一直没有替代。
  E2E：`模态框：点击遮罩或按 Esc 都不会关闭，点取消才关闭`（1 passed）。
- [x] 3.2 修正依赖「按 Esc 关闭抽屉」的既有 helper：`closeAssetDrawer` 改为点击标题栏关闭
  按钮，并在抽屉用例里补「按 Esc 仍可见」断言——抽屉已声明 `:close-on-press-escape="false"`，
  原 helper 会让历史/收藏相关用例失败。
- [x] 3.3 定向跑通：新模态框用例 1 passed；抽屉相关 3 条（入口切换、保存后回填、删除/取消收藏）
  全绿。复用 05:12 打包产物（晚于全部应用代码提交，本次只改 E2E 与规范，无需重新打包）。

## 4. 配置页文案

- [x] 4.1 筛选项「期望职位信息」改为「期望职位」，同步 `FILTER_LABELS`、状态圆点 label 与
  E2E 断言。提交：`328b1a4c`

## 5. 验证

- [x] 5.1 `openspec validate --all --strict` 通过（27/27）
- [x] 5.2 静态扫描 `modal-overlay-close.test.ts` 2 passed；`pnpm verify` 与
  `verify:typecheck-ratchet`（114 = 基线，语法错误 0）通过
- [x] 5.3 Windows 本机打包产物上目标 E2E 通过（`-g` 精确匹配，未跑全量）
