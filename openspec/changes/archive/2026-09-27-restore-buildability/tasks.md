## 1. 恢复可解析性

- [x] 1.1 删掉 `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:313` 处多余的内层 `try`
- [x] 1.2 删掉 `:376` 处同样的内层 `try`
- [x] 1.3 `pnpm --filter geekgeekrun-ui typecheck` 的语法错误（TS1472 ×2 + TS1005）清零

## 2. 恢复被删除的模块

- [x] 2.1 恢复 `packages/utils/puppeteer/local-storage.mjs`
- [x] 2.2 核对恢复内容与被删版本等价（去空白/分号比对，仅 prettier 风格差异）
- [x] 2.3 文件头写明「删除本文件的前提是自动开聊主脚本也迁到 Playwright」

## 3. 恢复 boss-operation.ts

- [x] 3.1 从 `141ac2d^` 取回文件体（289 行、7 个导出）
- [x] 3.2 只施加该提交声称的那一处改动（`Page` 的 import 换到 playwright）
- [x] 3.3 **与 `141ac2d^` diff，确认差异只有第 1 行**
- [x] 3.4 核对函数体用到的 Playwright API 均存在
      （`Page.$` / `Page.click` / `ElementHandle.click` / `ElementHandle.type`）

## 4. 类型与实参

- [x] 4.1 `waitForPage` 实参改为 `pageMapByName.boss!.context()`
- [x] 4.2 新增 `utils/playwright/{wait,local-storage,block-navigation,cookie}.d.mts`
- [x] 4.3 验证声明生效：故意改回 `.browser()` 时 `tsc` 报 TS2339，改回即消失

## 5. 验收

- [x] 5.1 `pnpm --filter geekgeekrun-ui build` 绿
- [x] 5.2 `pnpm test:unit` 全绿（911/911，当时）
- [x] 5.3 确认 `typecheck` 剩余 131 个错误属历史遗留（tsconfig 未改 + 8 个报错文件与 c4ebdb0 逐字相同）
