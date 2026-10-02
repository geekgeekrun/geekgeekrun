> **回溯立项（2026-10-02）**：实现已先行落地于 `fdefc70`，本文件按实际改动逐条回填。

## 1. 核实

- [x] 1.1 定位判定代码，确认只处理了 `=== ''` 一种缺失形态
- [x] 1.2 推演 `null` / `undefined` 的走向：`indexOf` 得 -1 → `-1 > 0` 为假 → 判定被跳过
- [x] 1.3 发现同一个洞也盖住「枚举外文案」，且后者会让筛选**整体**失效
- [x] 1.4 用本机库核实两种形态都真实存在：
      `boss_active_status_record.lastActiveStatus` NULL 88 条、空串 404 条
      （只取聚合计数，未读取任何个体数据）
- [x] 1.5 核实主 spec 措辞写的正是这个窄口径（「`activeTimeDesc` 为空」）

## 2. 实现

- [x] 2.1 新增 `boss-activeness.mjs`：`resolveActiveIndex` / `isBossNotActive`
- [x] 2.2 四类解析不出一律回落为最不活跃（design D1）
- [x] 2.3 返回 `recognized` / `missing` 两个标志，区分两种缺失（design D2）
- [x] 2.4 仅「文案不认识」触发告警回调；「页面没给」静默
- [x] 2.5 保留「线 ≤ 0 时一律不拦」（design D3）
- [x] 2.6 `index.mjs` 的判定收口到该模块，并在告警里写明
      「需要更新 activeDescList，否则所有职位都会被判为不活跃」

## 3. 测试

- [x] 3.1 29 例：四种缺失形态、枚举外文案、已认识文案的下标映射
- [x] 3.2 线上/线下边界（线=7 默认；线=9 用该用户实际配置复核）
- [x] 3.3 关闭筛选时的行为（0 / -1 / undefined / null / NaN）
- [x] 3.4 告警只在文案不认识时触发；不传回调不抛
- [x] 3.5 已验证退回「只认空字符串」的写法时其中 7 例转红

## 4. 验收

- [x] 4.1 `pnpm verify:modules` 通过
- [x] 4.2 `pnpm verify:worker-clean` 通过
- [x] 4.3 类型棘轮 117/117，语法错误 0
- [x] 4.4 单测 1207 passed
      —— 另有 10 例失败，全部是碰数据库的用例，报
      `NODE_MODULE_VERSION 140 vs 115`（本机 better-sqlite3 当前是 Electron ABI），
      与本变更无关
- [x] 4.5 `openspec validate fix-unknown-boss-activeness --strict` 通过

> **未做，且说明原因**：未在真实 BOSS 环境验证「没有活跃时间的职位确实不再被投递」。
> 隔离铁律禁止测试触达真实站点；该判定已是纯函数且有 29 例覆盖，
> 真实环境的确认只能由用户在日常使用中给出。
