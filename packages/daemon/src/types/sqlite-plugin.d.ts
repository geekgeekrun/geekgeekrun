/**
 * `@geekgeekrun/sqlite-plugin` 的类型声明。
 *
 * 该包**不产出 `.d.ts`**（`tsconfig.json` 未开 `declaration`），因此在
 * `strict` + `Node16` 下无法直接引用。
 *
 * 这里选择在本包内补声明，而**不是**去给 sqlite-plugin 打开 `declaration`：
 * 它的 `dist/` 扁平布局已经很脆（`tsconfig.json` 必须显式排除 `*.test.ts`，
 * 否则布局被破坏，见 `CLAUDE.md`），而它的构建脚本又是「容忍非零退出」的
 * ——一旦声明生成报错，可能悄悄产出不完整的 `dist/`，波及所有消费方。
 * 在本变更的风险预算里，那个代价换不来什么。
 *
 * 查询的正确性由「等价性比对」保证，而不是靠这里的类型。
 */

// 实体不再在这里声明：查询改为按**实体名字符串**取仓库，因此生产代码根本不 import
// 实体类。那既绕开了跨 CJS/ESM 边界的类身份问题，也省掉了七条只为过编译而存在的声明。

declare module '@geekgeekrun/sqlite-plugin' {
  import type { DataSource } from 'typeorm'
  export function initDb(dbFilePath: string): Promise<DataSource>
}
