/**
 * 监听守护进程通过 stdin 管道发来的信号。
 *
 * 6.3 跨进程 focus 机制：daemon 侧 spawn UI 子进程时用
 * `stdio: ['pipe', ...]`，后续同 mode 重启动时不再 spawn 新进程，
 * 而是向已有进程的 stdin 写入 `{ type: 'focus' }` 信号，
 * UI 侧收到后将窗口带到前台。
 *
 * 如果 stdin 不是 pipe（例如开发时直接 `electron . --mode=xxx` 跑），
 * 则静默跳过——此时没有 daemon 会发信号，不需要处理。
 */

interface DaemonSignal {
  type: 'focus'
}

export function listenStdinFocus(onFocus: () => void): void {
  // 只有 daemon 用 pipe spawn 时 stdin 才是 pipe；开发时是 TTY，直接跳过
  if (!process.stdin.isTTY) {
    try {
      process.stdin.setEncoding('utf-8')
      let buffer = ''
      process.stdin.on('data', (chunk: string) => {
        buffer += chunk
        let nlIdx: number
        while ((nlIdx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nlIdx).trim()
          buffer = buffer.slice(nlIdx + 1)
          if (!line) continue
          try {
            const sig = JSON.parse(line) as DaemonSignal
            if (sig.type === 'focus') {
              console.log('[stdin-focus] received focus signal')
              onFocus()
            }
          } catch {
            // 不是合法 JSON 或不是我们认识的信号类型——忽略
          }
        }
      })
      console.log('[stdin-focus] listening on stdin for daemon signals')
    } catch (err) {
      console.warn('[stdin-focus] failed to set up stdin listener:', (err as Error).message)
    }
  } else {
    console.log('[stdin-focus] stdin is TTY (no daemon), skipping')
  }
}
