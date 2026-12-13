> **回溯立项（2026-10-02）**：实现已先行落地于 `1793752`，本文件按实际改动逐条回填。

## 1. 核对薪资区间判断（结论：正确）

- [x] 1.1 用用户给的六条用例逐条复现
- [x] 1.2 **更正一次自己的误判**：首次复现漏抄了取值末尾的 `|| null`，
      错判成「留空会拦下所有岗位」；照原样复现后六条全绿
- [x] 1.3 核对年包口径的折算（`月薪 k × 发薪月数 ÷ 10`，缺省 12 个月）
- [x] 1.4 核对解析不出区间的岗位（面议 / 日结）不会被误判为不合适

## 2. KI-24 · 列表级预筛把所有岗位都拉黑

- [x] 2.1 复现：城市清单为空 + 薪资筛选已开 + 策略 NO_OP → 列表内全部岗位被拉黑
- [x] 2.2 核实默认模板就是这个组合（`expectCityList: []`、
      `expectSalaryNotMatchStrategy` 缺省为 `NO_OP`）
- [x] 2.3 提取 `job-prefilter.mjs`：`shouldPreBlockByCity` / `pickCityMismatchJobIds`
- [x] 2.4 给动作加前提：城市清单非空；两个触发条件原样保留（design D1）
- [x] 2.5 `index.mjs` 的那段 if 收口到 `pickCityMismatchJobIds`
- [x] 2.6 12 例单测，含「只设薪资没填城市 → 一个都不屏蔽」回归断言
- [x] 2.7 已验证：退回原实现（只在条件里查 length）时该断言转红

## 3. 防住「把 `||` 改成 `??`」这个坑

- [x] 3.1 `hasIntersection` 遇到 NaN 抛 TypeError，并在报错里说清该传 null/undefined
- [x] 3.2 4 例单测，并把来历写进用例注释
- [x] 3.3 核实生产调用方只剩 `salary-filter.mjs` 一处，入参由 `parseSalaryBound` 保证

## 4. 提取薪资判断为可测模块（行为不变）

- [x] 4.1 `salary-filter.mjs`：`parseSalaryBound` / `normalizeExpectInterval` /
      `isSalaryFilterConfigured` / `toJobInterval` / `isSalarySuit`
- [x] 4.2 与原 `parseFloat(x) || null` **逐例比对**（16 个取值），
      差异两处且都不可能从表单产生（design D3 表）
- [x] 4.3 保留「0 按没设处理」——当成真实上限会拦下所有岗位
- [x] 4.4 `index.mjs` 的 `checkIfSalarySuit` 收口为薄封装；
      `isSalaryFilterEnabled` 改用 `isSalaryFilterConfigured`
- [x] 4.5 37 例单测：用户六条 + 对称侧 + 端点相碰 + 差一块钱 + 包含关系 +
      上下限填反 + 小数 + 解不出区间 + 0 的含义 + 年包折算与口径差异

## 5. 顺带

- [x] 5.1 修 `ui-requests.service.test.ts` 的一个 flake（固定 10ms 等待 → 按条件等）
- [x] 5.2 KNOWN-ISSUES 记入 KI-24（FIXED），并记下薪资判断的核对结论
      与「`||` 不能改成 `??`」这条

## 6. 验收

- [x] 6.1 `pnpm verify:modules` 通过（459 个内部引用）
- [x] 6.2 `pnpm verify:worker-clean` 通过
- [x] 6.3 类型棘轮 117/117，语法错误 0
- [x] 6.4 单测 1178 passed
      —— 另有 10 例失败，**全部**是碰数据库的用例，报
      `NODE_MODULE_VERSION 140 vs 115`：本机 better-sqlite3 当前是 Electron ABI
      （开发态应用在运行），与本变更无关
- [x] 6.5 `openspec validate fix-city-prefilter-and-salary-bounds --strict` 通过

> **未做，且说明原因**：未在真实 BOSS 环境跑一轮验证。本仓的隔离铁律禁止测试触达
> 真实站点，而这两段判断都是纯函数、已逐例比对并有 53 例单测覆盖。
> 真实环境的端到端确认只能由用户在日常使用中给出。
