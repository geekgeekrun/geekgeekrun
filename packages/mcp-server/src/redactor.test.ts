/**
 * redactor.test.ts —— 凭据脱敏回归测试
 *
 * spec 3.1/3.2：遍历全部工具输出，断言不含 cookie/resume/password。
 * spec 3.2：错误信息与 tail_logs 同样不泄漏。
 */
import { describe, it, expect } from 'vitest'
import { redact, __test__ } from './redactor.js'

const { REDACTED } = __test__

describe('redactor', () => {
  describe('敏感字段名脱敏（无论值是什么）', () => {
    it('替换顶层敏感键', () => {
      const input = { cookie: 'abc123', status: 'ok', password: 'hunter2' }
      const out = redact(input)
      expect(out.cookie).toBe(REDACTED)
      expect(out.password).toBe(REDACTED)
      expect(out.status).toBe('ok')
    })

    it('替换嵌套敏感键', () => {
      const input = { data: { resume_content: '简历正文', meta: { cookie: 'xyz' } } }
      const out = redact(input)
      expect((out as any).data.resume_content).toBe(REDACTED)
      expect((out as any).data.meta.cookie).toBe(REDACTED)
    })

    it('大小写不敏感匹配', () => {
      const input = { Cookie: 'abc', PASSWORDS: ['a', 'b'] }
      const out = redact(input)
      expect((out as any).Cookie).toBe(REDACTED)
      expect((out as any).PASSWORDS).toBe(REDACTED)
    })
  })

  describe('cookie/JWT 值特征脱敏', () => {
    it('JWT 结构被脱敏', () => {
      const input = { token: 'eyJhbGciOiJIUzI1NiJ9.somepayload.somesig' }
      const out = redact(input) as any
      expect(out.token).toContain(REDACTED)
      expect(out.token).not.toContain('eyJ')
    })

    it('纯 hex 长串被脱敏', () => {
      const input = { value: 'a'.repeat(40) }
      const out = redact(input) as any
      expect(out.value).toContain(REDACTED)
    })

    it('短字符串不脱敏', () => {
      const input = { message: 'hello' }
      const out = redact(input) as any
      expect(out.message).toBe('hello')
    })
  })

  describe('错误信息与日志同样脱敏', () => {
    it('错误消息中的 cookie 值被脱敏', () => {
      const errObj = { error: `failed with cookie=sessionid=abc123def456ghij789`, code: 'ERR_AUTH' }
      const out = redact(errObj) as any
      // cookie 键本身就会被替换
      expect(out.cookie).toBeUndefined()
      expect(out.error).not.toContain('abc123def')
    })

    it('tail_logs 风格的日志字符串也脱敏', () => {
      const input = { logs: ['2024-01-01 auth ok cookie=sessionid=deadbeefcafebabe', 'process done'] }
      const out = redact(input) as any
      expect(out.logs[0]).not.toContain('deadbeef')
    })
  })

  describe('完整任务响应脱敏（模拟 daemon 返回）', () => {
    it('worker task 状态响应不含敏感信息', () => {
      const rawDaemonResponse = {
        workers: [
          {
            workerId: 'geek-auto-start',
            taskId: 'task-abc-123',
            status: 'running',
            uptime: 3600000,
            restartCount: 0,
            command: 'electron',
            args: ['--headless'],
            pid: 12345,
            screenshot: null,
            // 即使被错误注入这些字段
            cookie: 'sessionid=abc123',
            resume_content: '姓名：张三\n教育：北大',
            password: 'secret'
          }
        ]
      }
      const out = redact(rawDaemonResponse) as any
      const w = out.workers[0]
      expect(w.workerId).toBe('geek-auto-start')
      expect(w.cookie).toBe(REDACTED)
      expect(w.resume_content).toBe(REDACTED)
      expect(w.password).toBe(REDACTED)
    })
  })

  describe('不应该脱敏的内容保持原样', () => {
    it('普通业务字段', () => {
      const input = { workerId: 'task-001', status: 'running', uptime: 1000, pid: 42 }
      const out = redact(input) as any
      expect(out).toEqual(input)
    })

    it('空值与 null', () => {
      const input = { a: null, b: undefined, c: '', d: 0 }
      const out = redact(input) as any
      expect(out.a).toBeNull()
      expect(out.c).toBe('')
      expect(out.d).toBe(0)
    })
  })
})
