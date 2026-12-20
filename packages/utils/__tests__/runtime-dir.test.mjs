import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import os from 'node:os'
import path from 'node:path'
import {
  RUNTIME_DIR_ENV_KEY,
  getRuntimeFolderPath,
  normalizeRuntimeDirEnv
} from '../runtime-dir.mjs'

const FAKE_HOME = path.join(path.sep === '\\' ? 'C:\\' : '/', 'fake-home')

describe('runtime-dir', () => {
  let prevEnv

  beforeEach(() => {
    prevEnv = process.env[RUNTIME_DIR_ENV_KEY]
    delete process.env[RUNTIME_DIR_ENV_KEY]
    vi.spyOn(os, 'homedir').mockReturnValue(FAKE_HOME)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (prevEnv === undefined) {
      delete process.env[RUNTIME_DIR_ENV_KEY]
    } else {
      process.env[RUNTIME_DIR_ENV_KEY] = prevEnv
    }
  })

  it('未设置环境变量时回退 homedir/.geekgeekrun', () => {
    expect(getRuntimeFolderPath()).toBe(path.join(FAKE_HOME, '.geekgeekrun'))
  })

  it('空白字符串视同未设置', () => {
    process.env[RUNTIME_DIR_ENV_KEY] = '   '
    expect(getRuntimeFolderPath()).toBe(path.join(FAKE_HOME, '.geekgeekrun'))
  })

  it('设置绝对路径时原样采用（归一为绝对）', () => {
    const abs = path.resolve(FAKE_HOME, 'custom-runtime')
    process.env[RUNTIME_DIR_ENV_KEY] = abs
    expect(getRuntimeFolderPath()).toBe(abs)
  })

  it('设置相对路径时解析为基于 cwd 的绝对路径', () => {
    process.env[RUNTIME_DIR_ENV_KEY] = 'rel/dir'
    expect(getRuntimeFolderPath()).toBe(path.resolve('rel/dir'))
  })

  it('前导 ~/ 展开为 homedir', () => {
    process.env[RUNTIME_DIR_ENV_KEY] = '~/ggr'
    expect(getRuntimeFolderPath()).toBe(path.join(FAKE_HOME, 'ggr'))
  })

  it('normalizeRuntimeDirEnv 写回绝对路径且幂等', () => {
    process.env[RUNTIME_DIR_ENV_KEY] = '~/ggr'
    const first = normalizeRuntimeDirEnv()
    expect(first).toBe(path.join(FAKE_HOME, 'ggr'))
    expect(process.env[RUNTIME_DIR_ENV_KEY]).toBe(first)
    // 二次调用：env 已是绝对路径，结果不变
    expect(normalizeRuntimeDirEnv()).toBe(first)
    expect(process.env[RUNTIME_DIR_ENV_KEY]).toBe(first)
  })

  it('未设置时归一化会把默认绝对路径写入 env（供子进程继承）', () => {
    const resolved = normalizeRuntimeDirEnv()
    expect(resolved).toBe(path.join(FAKE_HOME, '.geekgeekrun'))
    expect(process.env[RUNTIME_DIR_ENV_KEY]).toBe(resolved)
  })
})
