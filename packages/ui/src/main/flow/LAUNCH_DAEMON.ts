;(async () => {
  // 旧 JSONL 通道：本变更一行不改，就绪判定（fd 3 的 DAEMON_READY）仍由它负责
  await import('@geekgeekrun/pm/daemon.js')

  // 新的本地 HTTP + WebSocket 服务端，与旧通道同进程、共生共死。
  //
  // 整段包 try/catch 且**失败只记录不抛出**：本阶段没有任何调用方依赖新通道，
  // 它的故障不得让既有调用方连不上守护进程（spec: 新服务端启动失败时旧通道仍可用）。
  try {
    const { app } = await import('electron')
    const { bootstrapDaemonService } = await import('@geekgeekrun/daemon')
    // 旧通道的会话与任务计数：空转判定要看的是**整个守护进程**闲不闲，而两扇门
    // 各管一半。由这里（同时持有两者的唯一一处）注入，新包因此不必依赖注定要被
    // 删除的旧包。
    const pmState = (await import('@geekgeekrun/pm/state.js')) as unknown as {
      default: { userProcessClients: Set<unknown>; workers: Map<unknown, unknown> }
    }
    const legacy = pmState.default ?? (pmState as unknown as typeof pmState.default)
    // 写进锁文件与 /healthz 的是**应用版本**而非协议包版本——它要能回答
    // 「现在跑着的是哪一个构建」，守护包自身的版本号对诊断没有意义
    const handle = await bootstrapDaemonService({
      version: app.getVersion(),
      keepAlive: process.argv.includes('--keep-alive'),
      getLegacyCounts: () => ({
        sessions: legacy.userProcessClients.size,
        tasks: legacy.workers.size
      })
    })
    console.log(`[daemon] local service listening on 127.0.0.1:${handle.port}`)
  } catch (err) {
    console.error('[daemon] local service failed to start; legacy channel is unaffected', err)
  }
})()

export {}
