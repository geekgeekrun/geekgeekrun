import { describe, it, expect } from 'vitest'
import { UI_ENTRY_ARGS_ENV_KEY, parseUiEntryArgs } from './spawn-contract.mjs'

describe('UI_ENTRY_ARGS_ENV_KEY', () => {
  it('键名是约定的字面量——两侧靠它对齐，改名即断约', () => {
    expect(UI_ENTRY_ARGS_ENV_KEY).toBe('GEEKGEEKRUN_UI_ENTRY_ARGS')
  })
})

describe('parseUiEntryArgs', () => {
  it('打包模式：显式的空数组是合法值', () => {
    expect(parseUiEntryArgs('[]')).toEqual([])
  })

  it('开发模式：返回入口路径', () => {
    expect(parseUiEntryArgs(JSON.stringify(['/abs/path/to/app']))).toEqual(['/abs/path/to/app'])
  })

  it('**没人设置时抛错，而不是当成空数组**——这正是此前那个 bug 的形状', () => {
    expect(() => parseUiEntryArgs(undefined)).toThrow(/缺少 GEEKGEEKRUN_UI_ENTRY_ARGS/)
  })

  it('空字符串也算设置了，但不是合法 JSON', () => {
    expect(() => parseUiEntryArgs('')).toThrow(/不是合法 JSON/)
  })

  it('不是数组时抛错', () => {
    expect(() => parseUiEntryArgs('"/abs/path"')).toThrow(/必须是字符串数组/)
  })

  it('数组元素不是字符串时抛错', () => {
    expect(() => parseUiEntryArgs('["/abs/path", 42]')).toThrow(/必须是字符串数组/)
  })
})
