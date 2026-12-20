// 实现在 `@geekgeekrun/utils/parser.mjs`（单一事实来源，原因见该文件头注释）。
// 这里保留 re-export，是为了让既有导入路径
// （`@geekgeekrun/sqlite-plugin/src/utils/parser`、`sqlite-plugin/src/index.ts` 的
// `export * from './utils/parser.js'`）全部保持不变。
export {
  parseCompanyScale,
  formatCompanyScale,
  parseSalary,
  formatJobSalary
} from '@geekgeekrun/utils/parser.mjs'
