/**
 * 守护进程主入口（被 Electron 主进程以 `--mode=launchDaemon` 拉起）。
 *
 * P8 后：不再需要 import `@geekgeekrun/pm/daemon.js`——守护进程自身就是完整的
 * HTTP + WebSocket 服务端。启动逻辑简化为调 `startSingletonDaemonService()`，
 * 空转退出、单例仲裁、事件广播全部内聚在 daemon 包内。
 */
;(async () => {
  const { app } = await import('electron')
  const { startSingletonDaemonService } = await import('@geekgeekrun/daemon')

  const started = await startSingletonDaemonService({
    version: app.getVersion(),
    keepAlive: process.argv.includes('--keep-alive')
  })
  if (started.outcome === 'serving') {
    console.log(`[daemon] local service listening on 127.0.0.1:${started.handle.port}`)
  } else if (started.outcome === 'reuse') {
    // 已经有一个实例在服务：本进程没有存在的必要。
    console.log(
      `[daemon] 已有实例在服务（pid ${started.lock.pid}, port ${started.lock.port}），本实例退出`
    )
    app.exit(0)
  } else {
    console.error(`[daemon] 未能取得单例锁，本实例退出：${started.reason}`)
    app.exit(0)
  }
})()

export {}
