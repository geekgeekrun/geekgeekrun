import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readScheduleCount } from './schedules.js'

const dirs: string[] = []
function tempFile(content?: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-sched-'))
  dirs.push(dir)
  const file = path.join(dir, 'schedules.json')
  if (content !== undefined) {
    fs.writeFileSync(file, content)
  }
  return file
}

afterEach(() => {
  while (dirs.length) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true })
  }
})

describe('定时任务计数（只读不执行）', () => {
  it('文件不存在视为没有', () => {
    expect(readScheduleCount(tempFile())).toBe(0)
  })

  it('数组形式按长度计', () => {
    expect(readScheduleCount(tempFile('[{"id":"a"},{"id":"b"}]'))).toBe(2)
  })

  it('对象里带 schedules 数组同样识别', () => {
    expect(readScheduleCount(tempFile('{"schedules":[{"id":"a"}]}'))).toBe(1)
  })

  it('空数组是 0', () => {
    expect(readScheduleCount(tempFile('[]'))).toBe(0)
  })

  // 判定「没有」的后果是守护进程可能提前退出（下次用得着时再拉起即可）；
  // 判定「有」的后果是它永远不退——那正是本变更要消灭的现状。故一律从宽判「没有」。
  it.each([
    ['不是 JSON', '这不是 json'],
    ['是个数字', '42'],
    ['是个字符串', '"nope"'],
    ['对象但没有 schedules', '{"foo":1}'],
    ['schedules 不是数组', '{"schedules":"nope"}']
  ])('内容不可解读（%s）时视为没有', (_label, content) => {
    expect(readScheduleCount(tempFile(content))).toBe(0)
  })
})
