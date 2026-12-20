/**
 * 守护进程的旧 Electron 入口（以 `--mode=launchDaemon` 拉起）。
 *
 * **默认路径已不再使用**：界面现在以 `ELECTRON_RUN_AS_NODE=1` 直接运行守护进程
 * 包的 CLI 入口，见 `launch-daemon.ts` 的 `resolveDaemonEntryScript()`。本入口保留
 * 一个版本，仅用于人工回滚与排障——它仍能正常启动守护进程，只是要多付一次完整
 * Electron 主进程的启动成本。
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
