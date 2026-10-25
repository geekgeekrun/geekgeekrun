#!/usr/bin/env node
/**
 * 手工同步 BOSS 官方职位类型枚举。
 *
 *   pnpm run sync:boss-position-types
 *
 * 数据只用于「职位类型正则」的生成（UI 选择器 + Prompt→正则的模型目录），
 * 不在测试或运行时联网。同步后请提交 `boss-position-types.json`，并跑
 * `packages/geek-auto-start-chat-with-boss/boss-position-types.test.mjs`。
 *
 * 接口：https://www.zhipin.com/wapi/zpCommon/data/getCityShowPosition
 * 该接口目前无需登录即可返回全量一级/二级/三级职位类型；如果被风控拦截，
 * 用浏览器打开接口、把 `zpData.position` 保存成 JSON 后手工替换数据文件。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeBossPositionTypes } from '../packages/geek-auto-start-chat-with-boss/boss-position-types.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = path.join(ROOT, 'packages/geek-auto-start-chat-with-boss/boss-position-types.json')
const ENDPOINT = 'https://www.zhipin.com/wapi/zpCommon/data/getCityShowPosition'

const response = await fetch(ENDPOINT, {
  headers: {
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    referer: 'https://www.zhipin.com/'
  }
})
if (!response.ok) {
  throw new Error(`拉取 BOSS 职位类型失败：HTTP ${response.status}`)
}
const payload = await response.json()
if (payload?.code !== 0) {
  throw new Error(`拉取 BOSS 职位类型失败：${payload?.message ?? 'unknown error'}`)
}
const tree = normalizeBossPositionTypes(payload?.zpData?.position)
if (!tree.length) {
  throw new Error('BOSS 职位类型返回为空，未写入文件')
}
fs.writeFileSync(OUTPUT, `${JSON.stringify(tree, null, 2)}\n`)

let total = 0
const walk = (nodes) => {
  for (const node of nodes) {
    total += 1
    if (node.subLevelModelList) walk(node.subLevelModelList)
  }
}
walk(tree)
console.log(`已写入 ${path.relative(ROOT, OUTPUT)}：${tree.length} 个一级类型，${total} 个节点`)
