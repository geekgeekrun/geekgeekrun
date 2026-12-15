import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isZhijueNavigation, ZHIJUE_AI_URL } from '../src/common/zhijue-origin.mjs'

test('only the official HTTPS origin can navigate the isolated AI window', () => {
  assert.equal(isZhijueNavigation(ZHIJUE_AI_URL), true)
  assert.equal(isZhijueNavigation('https://www.deephire.cn/chat/123?x=1'), true)
  for (const url of [
    'http://www.deephire.cn/',
    'https://www.deephire.cn:8443/',
    'https://www.deephire.cn.evil.example/',
    'https://www.deephire.cn@evil.example/',
    'https://user@www.deephire.cn/',
    'https://deephire.cn/',
    'file:///tmp/index.html',
    'javascript:alert(1)',
    'about:blank',
    'not a URL'
  ]) assert.equal(isZhijueNavigation(url), false, url)
})
