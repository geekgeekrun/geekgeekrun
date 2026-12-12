import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useOobeStore } from './store'

const INITIAL = {
  cookieValid: false,
  lastBrowser: null,
  llmConfigList: [],
  llmConfigured: false,
  agreementAccepted: false,
  oobeStarted: false,
  oobeCompleted: false
}

describe('OOBE store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('初始为空，initialize 后生成草稿', () => {
    const store = useOobeStore()
    expect(store.state).toBeNull()

    store.initialize(INITIAL)
    expect(store.state?.salaryTypeList).toEqual([])
    expect(store.state?.cities).toEqual([])
    expect(store.state?.llmIntent).toBeNull()
    expect(store.state?.matchType).toBe('regex')
  })

  it('reset 清空草稿', () => {
    const store = useOobeStore()
    store.initialize(INITIAL)
    store.reset()
    expect(store.state).toBeNull()
  })
})
