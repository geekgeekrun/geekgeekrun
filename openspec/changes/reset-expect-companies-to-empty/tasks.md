## 1. 重置逻辑

- [x] 1.1 `index.vue` 增加筛选项级重置目标映射：`expectCompanies` 重置为空字符串，其余筛选项
      仍按 `initialFilterSnapshot` 回填；成功提示对该项显示「已清空“期望投递公司”」。验证：
      组件/E2E 中双击带名单的配置后输入框为空
- [x] 1.2 `FilterStatusDot.vue` 增加可选的恢复动作文案（默认「双击恢复初始值」），期望投递
      公司传入「双击清空」。验证：`FilterStatusDot.test.ts` 断言两种提示文案

## 2. 测试

- [x] 2.1 `e2e/auto-chat-config.spec.ts`：以 `expectCompanies: ['字节跳动', '腾讯']` 启动，
      断言输入框回显名单、圆点为绿；双击圆点后输入框为空、圆点为灰；断言 `boss.json` 未被
      改写；保留工作地「双击恢复页面加载值」的既有用例。验证：目标 spec 44 条全部通过
- [x] 2.2 单测：`FilterStatusDot.test.ts` 覆盖自定义恢复动作文案；跑
      `pnpm test:unit`（或目标文件）全绿。验证：全量 185 文件 / 2060 通过 / 11 跳过

## 3. 验收

- [x] 3.1 `openspec validate reset-expect-companies-to-empty --strict` 通过
- [x] 3.2 `build:unpack` 后跑 `auto-chat-config.spec.ts` 通过；`pnpm verify` 与类型棘轮不超基线。
      验证：44 passed；`pnpm verify` 通过；类型棘轮 114 = 基线
