## 1. 模块解析校验

- [x] 1.1 新增 `scripts/verify-module-resolution.mjs`
- [x] 1.2 支持扩展名补全、`/index.*`、`dist/`→`src/` 回退
- [x] 1.3 支持 TS ESM 的 `.js`→`.ts` 改写（第一版漏了这条，误报 152 处）
- [x] 1.4 范围限定为相对路径 + `@geekgeekrun/*`，排除外部包与别名
- [x] 1.5 **验证能看见失败**：临时移走 `utils/puppeteer/local-storage.mjs`，
      脚本准确报出该条并 `exit 1`

## 2. typecheck 棘轮

- [x] 2.1 新增 `scripts/verify-typecheck-ratchet.mjs` 与 `scripts/typecheck-baseline.json`
- [x] 2.2 语法错误（TS1xxx）单独计数、零容忍
- [x] 2.3 类型错误与基线比较，只降不升；`--update` 显式下调
- [x] 2.4 **验证能看见失败**：重新制造 D10 的语法错误，棘轮报错并 `exit 1`
      （同时确认总错误数此时从 131 掉到 2——印证了分开计数的必要性）
- [x] 2.5 记录基线 131，并在文件内写明其为历史遗留及核实依据

## 3. 流水线

- [x] 3.1 新增 `.github/workflows/ci.yml`，push（非 tag）+ PR 触发
- [x] 3.2 步骤顺序：verify:modules → verify:worker-clean → 棘轮 → test:unit → build UI
- [x] 3.3 `verify-p5-worker-clean.mjs` 接入（此前全仓无调用方）
- [x] 3.4 `package.json` 新增 `verify` / `verify:modules` / `verify:worker-clean`
      / `verify:typecheck-ratchet`
- [x] 3.5 YAML 经解析校验

## 4. 验收

- [x] 4.1 整条流水线在本地按同样顺序串行跑通
- [x] 4.2 记录已知 flake 与其性质（singleton 并发用例、与 build 并发时的 ABI 冲突）
