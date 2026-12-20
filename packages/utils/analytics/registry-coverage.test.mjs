import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { EVENT_SCHEMAS, REGISTERED_EVENT_NAMES, isRegisteredEvent } from './events.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const uiSrc = path.join(root, 'packages/ui/src')

function collectUiEvents() {
  const names = new Set()
  const callRe = /\bgtag(?:Renderer)?\(\s*['"]([a-z][a-z0-9_-]*)['"]/g
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (['node_modules', 'dist', 'out'].includes(entry.name)) continue
        walk(full)
        continue
      }
      if (!/\.(ts|vue|mjs|js)$/.test(entry.name)) continue
      if (/\.test\./.test(entry.name)) continue
      const text = fs.readFileSync(full, 'utf-8')
      for (const m of text.matchAll(callRe)) names.add(m[1].replace(/-/g, '_'))
      if (entry.name === 'analyticsEvents.ts') {
        for (const m of text.matchAll(/:\s*'([a-z][a-z0-9_]+)'/g)) names.add(m[1])
      }
    }
  }
  walk(uiSrc)
  names.add('reset_template_clicked_in_main_form')
  names.add('confirm_invalid_rt_tip_dialog')
  return names
}

describe('事件注册表覆盖', () => {
  it('所有新 schema 事件名均为 snake_case 且唯一', () => {
    const keys = Object.keys(EVENT_SCHEMAS)
    expect(new Set(keys).size).toBe(keys.length)
    for (const key of keys) expect(key).toMatch(/^[a-z][a-z0-9_]*[a-z0-9]$/)
    expect(new Set(REGISTERED_EVENT_NAMES).size).toBe(REGISTERED_EVENT_NAMES.length)
  })

  it('UI 源码中的 gtag 调用均已在注册表登记', () => {
    const missing = [...collectUiEvents()].filter((name) => !isRegisteredEvent(name))
    expect(missing).toEqual([])
  })

  it('既有敏感参数已从调用点清理', () => {
    const indexVue = fs.readFileSync(
      path.join(uiSrc, 'renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue'),
      'utf-8'
    )
    expect(indexVue).not.toMatch(/expect_job_(name|type|desc)_reg_exp_str\s*:/)
    const commonTs = fs.readFileSync(
      path.join(uiSrc, 'renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts'),
      'utf-8'
    )
    expect(commonTs).not.toMatch(/gtagRenderer\('(?:valid|invalid)_reg_exp_for_[a-z_]+',\s*\{\s*v:/)
    expect(commonTs).toContain('length_bucket')
  })
})
