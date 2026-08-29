import { describe, it, expect } from 'vitest'
import { AUTO_CHAT_ERROR_EXIT_CODE } from './enums.mjs'

// 期望的「名 -> 码」定义（与协议包的退出原因注册表保持同步）
// 自 P0 起 CLI 与 UI 收敛为同一份注册表的派生视图，故此处补齐 LLM_UNAVAILABLE。
// main.mjs 不产出该码，daemon-main.mjs 的重启决策因此不变。
const EXPECTED = {
  NORMAL: 0,
  COOKIE_INVALID: 81,
  LOGIN_STATUS_INVALID: 82,
  ERR_INTERNET_DISCONNECTED: 83,
  ACCESS_IS_DENIED: 84,
  PUPPETEER_IS_NOT_EXECUTABLE: 85,
  LLM_UNAVAILABLE: 86
}

describe('AUTO_CHAT_ERROR_EXIT_CODE 名 -> 码', () => {
  it.each(Object.entries(EXPECTED))('%s === %i', (name, code) => {
    expect(AUTO_CHAT_ERROR_EXIT_CODE[name]).toBe(code)
  })
})

describe('AUTO_CHAT_ERROR_EXIT_CODE 码 -> 名（反向映射）', () => {
  it.each(Object.entries(EXPECTED))('code %i (%s) 反查回名', (name, code) => {
    // 注意对象键统一为字符串
    expect(AUTO_CHAT_ERROR_EXIT_CODE[code]).toBe(name)
  })
})

describe('AUTO_CHAT_ERROR_EXIT_CODE 结构完整性', () => {
  it('双向映射后条目数为 名数 + 码数（无键冲突）', () => {
    // 7 个名 + 7 个码，且 NORMAL=0 的反向键 "0" 与任何名不冲突
    const keys = Object.keys(AUTO_CHAT_ERROR_EXIT_CODE)
    expect(keys.length).toBe(Object.keys(EXPECTED).length * 2)
  })

  it('数值型 value 恰为全部退出码集合', () => {
    const numericValues = Object.values(AUTO_CHAT_ERROR_EXIT_CODE)
      .filter((it) => typeof it === 'number')
      .sort((a, b) => a - b)
    expect(numericValues).toEqual(Object.values(EXPECTED).sort((a, b) => a - b))
  })

  it('每个码的反查名，其正向映射又回到该码（往返一致）', () => {
    for (const code of Object.values(EXPECTED)) {
      const name = AUTO_CHAT_ERROR_EXIT_CODE[code]
      expect(AUTO_CHAT_ERROR_EXIT_CODE[name]).toBe(code)
    }
  })

  it('daemon 判定逻辑：数值 value 集合可用于识别已知退出码', () => {
    const knownCodes = Object.values(AUTO_CHAT_ERROR_EXIT_CODE).filter(
      (it) => typeof it === 'number'
    )
    expect(knownCodes.includes(81)).toBe(true)
    expect(knownCodes.includes(999)).toBe(false)
  })
})
