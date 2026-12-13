import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import {
  hasValidBossCookie,
  isOobeComplete,
  markOobeComplete,
  oobeCompleteFlagPath,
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
  for (const file of [oobeCompleteFlagPath, firstLaunchNoticeApproveFlagPath]) {
    fs.rmSync(file, { force: true })
  }
  fs.rmSync(cookiePath, { force: true })
  delete process.env.GEEKGEEKRUN_FORCE_OOBE
}

describe('OOBE 首次启动标志', () => {
  beforeEach(resetStorage)
  afterEach(() => {
    delete process.env.GEEKGEEKRUN_FORCE_OOBE
  })

  it('全新用户（无标志、无 Cookie）需要展示向导', () => {
    expect(shouldShowOobe()).toBe(true)
  })

  it('完成标志存在时不会自动展示', () => {
    markOobeComplete({ acceptedAgreement: false })
    expect(isOobeComplete()).toBe(true)
    expect(shouldShowOobe()).toBe(false)
  })

  it('测试强制开关可以绕过完成标志与 Cookie，仅用于 E2E', () => {
    markOobeComplete({ acceptedAgreement: false })
    fs.writeFileSync(cookiePath, JSON.stringify(VALID_COOKIE))
    process.env.GEEKGEEKRUN_FORCE_OOBE = '1'
    expect(shouldShowOobe()).toBe(true)
  })

  it('有有效 Cookie 的老用户升级后仍展示一次，不静默写完成标志', () => {
    fs.writeFileSync(cookiePath, JSON.stringify(VALID_COOKIE))
    expect(hasValidBossCookie()).toBe(true)
    expect(shouldShowOobe()).toBe(true)
    expect(isOobeComplete()).toBe(false)
  })

  it('老用户完成或跳过后不会自动展示', () => {
    fs.writeFileSync(cookiePath, JSON.stringify(VALID_COOKIE))
    markOobeComplete({ acceptedAgreement: true })
    expect(shouldShowOobe()).toBe(false)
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
