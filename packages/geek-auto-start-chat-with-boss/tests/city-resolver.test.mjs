import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CityResolutionError,
  FILTER_CODE_CATALOG,
  clearLiveCityMapsCache,
  listCities,
  loadLiveCityMaps,
  loadLocalCityMaps,
  resolveCity,
  resolveCitySync,
  resolveFilterCode
} from '../city-resolver.mjs'
import { companySelections, normalizeCompanyFilterKey } from '../job-filter-config.mjs'
import { sqlitePluginOptionsForConfig } from '../job-comparison-scope.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

test('city resolver covers all 374 static cities including 全国, 市 suffix aliases and reverse 9-digit codes', () => {
  const { nameToCode } = loadLocalCityMaps()
  assert.equal(nameToCode.size, 374)
  assert.deepEqual(resolveCitySync('全国'), { name: '全国', code: '100010000' })
  assert.deepEqual(resolveCitySync('上海'), { name: '上海', code: '101020100' })
  assert.deepEqual(resolveCitySync('上海市'), { name: '上海', code: '101020100' })
  assert.deepEqual(resolveCitySync('101020100'), { name: '上海', code: '101020100' })
  assert.deepEqual(resolveCitySync('赣州'), { name: '赣州', code: '101240700' })
  assert.deepEqual(resolveCitySync('101999999'), { name: '101999999', code: '101999999' })
  assert.throws(() => resolveCitySync('火星市'), CityResolutionError)
  assert.throws(() => resolveCitySync(''), CityResolutionError)

  const jiangCities = listCities('江')
  assert.ok(jiangCities.some(c => c.name === '九江' && c.code === '101240200'))
  assert.ok(jiangCities.every(c => c.name.includes('江') || c.code.includes('江')))
})

test('live city sync validates BOSS business code and falls back safely on error', async t => {
  t.after(() => clearLiveCityMapsCache())
  const restrictedFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ code: 35, message: '访问频繁' })
  })
  await assert.rejects(loadLiveCityMaps({ fetchImpl: restrictedFetch, forceRefresh: true }), /code=35/)

  const okFetch = async (url) => ({
    ok: true,
    status: 200,
    json: async () => url.includes('hot/city.json')
      ? { code: 0, zpData: { hotCityList: [{ name: '测试新城', code: 101888888 }] } }
      : { code: 0, zpData: { cityGroup: [{ cityList: [{ name: '测试二城', code: 101777777 }] }] } }
  })
  assert.deepEqual(await resolveCity('测试新城', { useLive: true, fetchImpl: okFetch }), { name: '测试新城', code: '101888888' })
  assert.deepEqual(await resolveCity('测试二城', { useLive: true, fetchImpl: okFetch }), { name: '测试二城', code: '101777777' })
})

test('filter code catalog resolves names and codes including financing stages 801-808', () => {
  assert.equal(FILTER_CODE_CATALOG.stage['已上市'], '807')
  assert.deepEqual(resolveFilterCode('stage', '已上市'), { name: '已上市', code: '807' })
  assert.deepEqual(resolveFilterCode('stage', '807'), { name: '已上市', code: '807' })
  assert.deepEqual(resolveFilterCode('salary', '20-50k'), { name: '20-50K', code: '406' })
  assert.deepEqual(resolveFilterCode('experience', '105'), { name: '3-5年', code: '105' })
  assert.deepEqual(resolveFilterCode('degree', '本科'), { name: '本科', code: '203' })
  assert.deepEqual(resolveFilterCode('scale', '305'), { name: '1000-9999人', code: '305' })
  assert.throws(() => resolveFilterCode('stage', '不存在'), /无法识别/)
})

test('companySelections splits ASCII/Chinese commas and enumeration commas with case-insensitive dedup', () => {
  assert.deepEqual(companySelections('字节跳动, 阿里巴巴，shein、SHEIN\n字节跳动'), ['字节跳动', '阿里巴巴', 'shein'])
  assert.equal(
    normalizeCompanyFilterKey('SHEIN、字节跳动'),
    normalizeCompanyFilterKey('字节跳动, shein')
  )
})

test('sqlitePluginOptionsForConfig unifies GUI and CLI scope binding and company network-capture isolation', () => {
  const searchConfig = {
    'boss.json': {
      autoChatRunMode: 'collect',
      collectOnlyMatchingJobs: true,
      jobSourceList: [{ type: 'search', enabled: true, children: [{ enabled: true, keyword: 'AI Agent' }] }]
    },
    'common-job-condition-config.json': {},
    'target-company-list.json': ['字节跳动']
  }
  const searchOpts = sqlitePluginOptionsForConfig(searchConfig)
  assert.equal(searchOpts.collectOnlyMatched, true)
  assert.equal(searchOpts.captureNetworkDetails, true)
  assert.match(searchOpts.comparisonScope, /^v1:[a-f0-9]{64}$/)

  const companyConfig = {
    ...searchConfig,
    'boss.json': {
      ...searchConfig['boss.json'],
      collectOnlyMatchingJobs: false,
      jobSourceList: [{ type: 'company', enabled: true, children: [{ enabled: true, brandId: '0123456789abcdef1nRz', keyword: '' }] }]
    }
  }
  const companyOpts = sqlitePluginOptionsForConfig(companyConfig)
  assert.equal(companyOpts.collectOnlyMatched, false)
  assert.equal(companyOpts.captureNetworkDetails, false)
  assert.match(companyOpts.comparisonScope, /^v1:[a-f0-9]{64}$/)

  const guiWorkerSource = fs.readFileSync(
    path.resolve(here, '../../ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts'),
    'utf8'
  )
  assert.match(guiWorkerSource, /sqlitePluginOptionsForConfig/)
  assert.match(guiWorkerSource, /readRunConfigFile/)
})
