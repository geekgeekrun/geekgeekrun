import { afterEach, describe, expect, it } from 'vitest'
import {
  JOB_CURRENT_ITEM_FIELDS,
  JOB_DETAIL_BOSS_INFO_FIELDS,
  JOB_DETAIL_BRAND_COM_INFO_FIELDS,
  JOB_DETAIL_JOB_INFO_FIELDS,
  JOB_LIST_ITEM_FIELDS,
  readCurrentJobFromPage,
  readJobDetailFromPage,
  readJobListFromPage
} from './job-page-readers.mjs'

const originalDocument = globalThis.document

function stubDocument(selectorMap) {
  globalThis.document = {
    querySelector(selector) {
      return selectorMap[selector] ?? null
    }
  }
}

afterEach(() => {
  globalThis.document = originalDocument
})

describe('job page readers', () => {
  it('列表项只返回白名单字段，丢弃 Vue 内部字段、函数和额外字段', () => {
    stubDocument({
      '.page-jobs-main': {
        __vue__: {
          jobList: [
            {
              encryptJobId: 'job-1',
              encryptBossId: 'boss-1',
              brandName: 'A 公司',
              jobName: '前端开发',
              positionName: '前端',
              jobExperience: '3-5年',
              degreeName: '本科',
              salaryDesc: '20-30K',
              cityName: '北京',
              extraField: '不应带出',
              __ob__: { dep: {} },
              handler() {}
            }
          ]
        }
      }
    })

    const list = readJobListFromPage(JOB_LIST_ITEM_FIELDS)
    expect(list).toEqual([
      {
        encryptJobId: 'job-1',
        encryptBossId: 'boss-1',
        brandName: 'A 公司',
        jobName: '前端开发',
        positionName: '前端',
        jobExperience: '3-5年',
        degreeName: '本科',
        salaryDesc: '20-30K',
        cityName: '北京'
      }
    ])
    expect(JSON.stringify(list)).not.toContain('不应带出')
    expect(JSON.stringify(list)).not.toContain('__ob__')
  })

  it('列表不存在时返回空数组', () => {
    stubDocument({})
    expect(readJobListFromPage(JOB_LIST_ITEM_FIELDS)).toEqual([])
    stubDocument({ '.page-jobs-main': { __vue__: { jobList: null } } })
    expect(readJobListFromPage(JOB_LIST_ITEM_FIELDS)).toEqual([])
  })

  it('当前列表项只返回白名单字段，缺失时返回 null', () => {
    stubDocument({
      '.page-jobs-main': {
        __vue__: {
          currentJob: {
            encryptJobId: 'job-2',
            brandName: 'B 公司',
            salaryDesc: '30-40K',
            cityName: '上海',
            extra: 'drop'
          }
        }
      }
    })
    expect(readCurrentJobFromPage(JOB_CURRENT_ITEM_FIELDS)).toEqual({
      encryptJobId: 'job-2',
      brandName: 'B 公司',
      salaryDesc: '30-40K',
      cityName: '上海'
    })
    stubDocument({ '.page-jobs-main': { __vue__: { currentJob: null } } })
    expect(readCurrentJobFromPage(JOB_CURRENT_ITEM_FIELDS)).toBeNull()
  })

  it('详情按 jobInfo/bossInfo/brandComInfo 分组返回白名单字段', () => {
    stubDocument({
      '.job-detail-box': {
        __vue__: {
          data: {
            jobInfo: {
              encryptId: 'job-1',
              encryptUserId: 'boss-1',
              jobName: '前端开发',
              positionName: '前端',
              postDescription: '负责前端',
              salaryDesc: '20-30K',
              address: '北京海淀',
              extraJobField: 'drop',
              nested: { deep: true }
            },
            bossInfo: {
              name: '张三',
              title: 'HR',
              activeTimeDesc: '今日活跃',
              extraBossField: 'drop'
            },
            brandComInfo: {
              encryptBrandId: 'company-1',
              brandName: 'A 公司',
              industryName: '互联网',
              extraCompanyField: 'drop'
            }
          }
        }
      }
    })

    const detail = readJobDetailFromPage({
      jobInfo: JOB_DETAIL_JOB_INFO_FIELDS,
      bossInfo: JOB_DETAIL_BOSS_INFO_FIELDS,
      brandComInfo: JOB_DETAIL_BRAND_COM_INFO_FIELDS
    })
    expect(detail).toEqual({
      jobInfo: {
        encryptId: 'job-1',
        encryptUserId: 'boss-1',
        jobName: '前端开发',
        positionName: '前端',
        postDescription: '负责前端',
        salaryDesc: '20-30K',
        address: '北京海淀'
      },
      bossInfo: {
        name: '张三',
        title: 'HR',
        activeTimeDesc: '今日活跃'
      },
      brandComInfo: {
        encryptBrandId: 'company-1',
        brandName: 'A 公司',
        industryName: '互联网'
      }
    })
    expect(JSON.stringify(detail)).not.toContain('drop')
    expect(JSON.stringify(detail)).not.toContain('nested')
  })

  it('详情对象缺失时返回 null', () => {
    stubDocument({})
    expect(
      readJobDetailFromPage({
        jobInfo: JOB_DETAIL_JOB_INFO_FIELDS,
        bossInfo: JOB_DETAIL_BOSS_INFO_FIELDS,
        brandComInfo: JOB_DETAIL_BRAND_COM_INFO_FIELDS
      })
    ).toBeNull()
  })

  it('字段白名单包含业务消费方依赖的关键字段', () => {
    for (const key of ['encryptJobId', 'encryptBossId', 'brandName', 'salaryDesc', 'cityName']) {
      expect(JOB_LIST_ITEM_FIELDS).toContain(key)
    }
    for (const key of [
      'encryptId',
      'encryptUserId',
      'jobName',
      'positionName',
      'postDescription',
      'experienceName',
      'degreeName',
      'salaryDesc',
      'address',
      'locationName'
    ]) {
      expect(JOB_DETAIL_JOB_INFO_FIELDS).toContain(key)
    }
    expect(JOB_DETAIL_BOSS_INFO_FIELDS).toContain('activeTimeDesc')
    expect(JOB_DETAIL_BRAND_COM_INFO_FIELDS).toContain('brandName')
    expect(JOB_DETAIL_BRAND_COM_INFO_FIELDS).toContain('encryptBrandId')
  })
})
