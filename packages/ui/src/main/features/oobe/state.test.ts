import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import {
  hasValidBossCookie,
  isOobeComplete,
  isOobeStarted,
  markOobeComplete,
  markOobeStarted,
  oobeCompleteFlagPath,
  oobeStartedFlagPath,
  shouldShowOobe
} from './state'
import {
  firstLaunchNoticeApproveFlagPath,
  isFirstLaunchNoticeApproveFlagExist
} from '../first-launch-flag'

const storageDir = path.join(getRuntimeFolderPath(), 'storage')
const cookiePath = path.join(storageDir, 'boss-cookies.json')

const VALID_COOKIE = [
  {
    name: 'lastCity',
    value: '101010100',
    domain: '.zhipin.com',
    path: '/',
    secure: true,
    session: false,
    httpOnly: false
  }
]

function resetStorage() {
  fs.mkdirSync(storageDir, { recursive: true })
  for (const file of [
    oobeStartedFlagPath,
    oobeCompleteFlagPath,
    firstLaunchNoticeApproveFlagPath
  ]) {
    fs.rmSync(file, { force: true })
  }
  fs.rmSync(cookiePath, { force: true })
}

describe('OOBE 首次启动标志', () => {
  beforeEach(resetStorage)

  it('全新用户（无标志、无 Cookie）需要展示向导', () => {
    expect(shouldShowOobe()).toBe(true)
  })

  it('完成标志存在时不再自动展示', () => {
    markOobeComplete({ acceptedAgreement: false })
    expect(isOobeComplete()).toBe(true)
    expect(shouldShowOobe()).toBe(false)
  })

  it('开始标志优先于老用户迁移：中途退出且已有 Cookie 仍要展示', () => {
    fs.writeFileSync(cookiePath, JSON.stringify(VALID_COOKIE))
    markOobeStarted()
    expect(isOobeStarted()).toBe(true)
    expect(shouldShowOobe()).toBe(true)
  })

  it('有有效 Cookie 的老用户自动写完成标志并跳过', () => {
    fs.writeFileSync(cookiePath, JSON.stringify(VALID_COOKIE))
    expect(hasValidBossCookie()).toBe(true)
    expect(shouldShowOobe()).toBe(false)
    expect(isOobeComplete()).toBe(true)
  })

  it('Cookie 格式无效时不视为老用户', () => {
    fs.writeFileSync(cookiePath, JSON.stringify([]))
    expect(hasValidBossCookie()).toBe(false)
    expect(shouldShowOobe()).toBe(true)
  })

  it('完成时不传 acceptedAgreement 不写协议标志', () => {
    markOobeComplete({ acceptedAgreement: false })
    expect(isOobeComplete()).toBe(true)
    expect(isFirstLaunchNoticeApproveFlagExist()).toBe(false)
  })

  it('完成时传 acceptedAgreement 会写协议标志', () => {
    markOobeComplete({ acceptedAgreement: true })
    expect(isOobeComplete()).toBe(true)
    expect(isFirstLaunchNoticeApproveFlagExist()).toBe(true)
    expect(
      fs.readFileSync(firstLaunchNoticeApproveFlagPath, 'utf-8').trim().length
    ).toBeGreaterThan(0)
  })
})
