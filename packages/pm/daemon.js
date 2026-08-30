// 如果是通过 Electron 运行，禁用 GUI 和 Dock 图标
if (typeof require !== 'undefined') {
  try {
    const { app } = require('electron');
    if (app) {
      // 隐藏 Dock 图标（macOS）
      if (process.platform === 'darwin') {
        app.dock?.hide();
      }
      
      // 防止显示窗口
      app.on('ready', () => {
        // 不创建任何窗口，保持后台运行
      });
      
      // 防止在没有窗口时退出
      app.on('window-all-closed', (e) => {
        e.preventDefault();
        // 不退出应用，保持后台运行
      });
    }
  } catch (e) {
    // 不在 Electron 环境中，忽略
  }
}

const net = require('net');
const path = require('path');
const split2 = require('split2');
const fs = require('fs')
const { tmpdir } = require('os')
const osModule = require('os')
const { randomUUID } = require('crypto')

const ipcWritePipe = fs.createWriteStream(null, { fd: 3 })
let ipcSocketName = process.env.GEEKGEEKRUND_PIPE_NAME
if (!ipcSocketName) {
  process.env.GEEKGEEKRUND_PIPE_NAME = `geekgeekrun-d_${randomUUID()}`
  ipcSocketName = process.env.GEEKGEEKRUND_PIPE_NAME
}
const ipcSocketPath = process.platform === 'win32'
    ? `\\\\.\\pipe\\${ipcSocketName}`
    : path.join(tmpdir(), `${ipcSocketName}.sock`)

// 运行态提取到 ./state.js —— 新的 HTTP/WS 服务端要与本文件管同一批任务，
// 必须先有一份两扇门共同的依赖。
const {
  workers,
  userProcessClients,
  stoppedWorkers,
  pidToProcessInfoMap,
  ownership,
  stoppedTaskIds,
  exitReports
} = require('./state.js');

// `@geekgeekrun/protocol` 是纯 ESM，本文件是 CJS —— Node 20 下 CJS 不能 require ESM，
// 只能动态 import。在 listen 之前加载完成（那时还不可能有任何任务），因此下面各处
// 取用它时一定已经就绪。
let protocol = null;
const protocolReady = import('@geekgeekrun/protocol/exit-reasons.mjs').then((m) => {
  protocol = m;
});
const { createTaskId, sessionOwner } = require('./task-model.js');
const {
  spawnInOwnGroup,
  killTree,
  stopWithEscalation,
  killProcessesMatching
} = require('./process-group.js');
const { randomUUID: randomSessionId } = require('crypto');

// 一条连接即一个会话。此前只有一个匿名的 socket -> workerId 集合（socketToWorkerIdSetMap），
// 现在它有了名字，也有了「常驻」这个例外。
const sessionIdBySocket = new WeakMap();
function sessionIdOf(socket) {
  let id = sessionIdBySocket.get(socket);
  if (!id) {
    id = randomSessionId();
    sessionIdBySocket.set(socket, id);
  }
  return id;
}

/** 反查一个 taskId 当前对应的 workerId（未在运行则为 null）。任务数以个位计，扫描足矣。 */
function workerIdOfTask(taskId) {
  for (const [workerId, workerInfo] of workers.entries()) {
    if (workerInfo.taskId === taskId) {
      return workerId;
    }
  }
  return null;
}

// 创建TCP服务器
const server = net.createServer((socket) => {
  console.log('客户端已连接');

  // 使用 split2 按行分割流式数据，处理 JSONL 格式（每行一个 JSON）
  // split2 会自动处理 TCP 分包问题，确保每条完整的消息（以换行符结尾）才会触发
  const splitStream = split2();
  
  socket.pipe(splitStream).on('data', (line) => {
    const trimmedLine = line.toString().trim();
    if (!trimmedLine) {
      return; // 跳过空行
    }
    
    let _callbackUuid
    try {
      const message = JSON.parse(trimmedLine);
      _callbackUuid = message._callbackUuid
      handleMessage(socket, message);
    } catch (parseError) {
      console.error('解析JSON消息失败:', parseError.message);
      console.error('原始数据:', trimmedLine.substring(0, 100)); // 只打印前100个字符
      sendResponse(socket, _callbackUuid, { error: '无效的JSON格式', details: parseError.message });
    }
  });

  splitStream.on('error', (err) => {
    console.error('split2 流处理错误:', err);
    sendResponse(socket, null, { error: '流处理失败' });
  });

  socket.on('error', (err) => {
    console.error('Socket错误:', err);
  });

  socket.on('close', () => {
    console.log('客户端已断开连接');
    // 清理GUI客户端连接
    userProcessClients.delete(socket);
    // 清理工具进程连接
    for (const [workerId, workerInfo] of workers.entries()) {
      if (workerInfo.socket === socket) {
        console.log(`工具进程 ${workerId} 的连接已断开`);
        workerInfo.socket = null;
      }
    }
    // 归属不变式：owner 消失 ⇒ 其名下 task 全部停止。声明为 detached 的不受影响。
    const owner = sessionOwner(sessionIdOf(socket));
    ownership.takeAllOwnedBy(owner).forEach(taskId => {
      const workerId = workerIdOfTask(taskId);
      if (workerId) {
        stopWorker(workerId);
      }
    })
  });
});

// 处理消息
function handleMessage(socket, message) {
  message.type !== 'get-status' && console.log('收到消息:', message);
  const _callbackUuid = message._callbackUuid
  if (message.type === 'ping') {
    sendResponse(socket, _callbackUuid, {
      success: true, 
      message: 'pong'
    });
    return
  }
  if (message.type === 'user-process-register') {
    // GUI客户端的控制消息
    // 标记为GUI客户端
    if (!userProcessClients.has(socket)) {
      userProcessClients.add(socket);
    }
    sendResponse(socket, _callbackUuid, {
      success: true, 
    });
    return;
  }

  const workerId = message.workerId;
  const workerInfo = workers.get(workerId);
  switch (message.type) {
    // 从工具进程发送的消息（数据、心跳、截图等）
    case 'check-should-exit': {
      const workerId = message.workerId;
      const shouldExit = stoppedWorkers.has(workerId) || !workers.has(workerId);
      
      sendResponse(socket, _callbackUuid, {
        workerId: workerId,
        shouldExit: shouldExit
      });
      
      if (shouldExit) {
        console.log(`工具进程 ${workerId} 查询是否应该退出，返回: 是`);
      }
      return
    }
    case 'worker-to-gui-message': {
      // 将 prerequisite step 状态写入 worker 的 runtimeStorage
      if (
        workerInfo &&
        message.data?.type === 'prerequisite-step-by-step-check' &&
        message.data?.step?.id
      ) {
        workerInfo.runtimeStorage = workerInfo.runtimeStorage || {}
        workerInfo.runtimeStorage.stepStatusMapByStepId =
          workerInfo.runtimeStorage.stepStatusMapByStepId || {}
        workerInfo.runtimeStorage.stepStatusMapByStepId[
          message.data.step.id
        ] = {
          step: message.data.step,
          runRecordId: message.data.runRecordId
        }
      }

      // 转发工具进程消息到GUI客户端
      broadcastToGUI({
        type: 'worker-to-gui-message',
        workerId: workerId,
        data: message.data || message,
        timestamp: Date.now()
      });
      return
    }
    case 'worker-screenshot': {
      if (workerInfo && message.data && message.data.screenshot /* && workerInfo.socket === socket */) {
        // 如果携带截图信息，则在守护进程内缓存一份，供 get-status 使用
        try {
          workerInfo.latestScreenshot = message.data.screenshot;
          workerInfo.latestScreenshotAt = Date.now();
        } catch (e) {
          console.error('缓存 worker 截图信息失败:', e);
        }
      }
      return
    }

    // 从GUI进程发送的消息（数据、心跳、截图等）
    case 'start-worker': {
      const {
        workerId,
        command,
        args,
        env
      } = message
      if (workers.has(workerId)) {
        // 幂等键去重：同类任务已在运行则返回既有实例，不派生新进程
        console.log(`工具进程 ${workerId} 已在运行`);
        sendResponse(socket, _callbackUuid, {
          success: true,
          message: `工具进程 ${workerId} 已在运行`,
          workerId,
          taskId: workers.get(workerId)?.taskId ?? null,
          isAlreadyRunning: true
        });
        return;
      }
      // 竞态防护：worker 尚未注册就被请求停止（用户点“运行”后立即点“停止”，
      // stop-worker 先于 start-worker 到达）。此时 stopWorker 已把 workerId 记入
      // stoppedWorkers 却没有可杀的进程，若照常启动会让“先到的停止”落空。
      // 因此取消本次启动、清理停止标记，并补发 worker-exited，
      // 以解除主进程 stop 处理器对 worker-exited 的等待（否则停止 IPC 会一直挂起）。
      if (stoppedWorkers.has(workerId)) {
        stoppedWorkers.delete(workerId);
        console.log(`工具进程 ${workerId} 在启动前已被请求停止，取消启动`);
        broadcastToGUI({
          type: 'worker-exited',
          workerId,
          code: 0,
          signal: null,
          restarting: false,
          restartCount: 0
        });
        sendResponse(socket, _callbackUuid, {
          success: true,
          message: `工具进程 ${workerId} 在启动前已被停止，未启动`,
          workerId
        });
        return;
      }
      // owner 缺省为「发起方所在会话」；显式传 'detached' 表示常驻，不随会话消亡
      const owner = message.owner ?? sessionOwner(sessionIdOf(socket));
      const taskId = startWorker({
        workerId,
        command,
        args,
        env,
        owner
      });
      sendResponse(socket, _callbackUuid, {
        success: true, 
        message: `工具进程 ${message.workerId} 已启动`,
        workerId: message.workerId,
        taskId
      });
      return
    }

    case 'stop-worker': {
      stopWorker(message.workerId);
      sendResponse(socket, _callbackUuid, { 
        success: true, 
        message: `工具进程 ${message.workerId} 已停止`,
        workerId: message.workerId 
      });
      return
    }

    case 'get-status': {
      const status = getWorkersStatus();
      sendResponse(socket, _callbackUuid, {
        success: true, 
        workers: status 
      });
      return
    }

    default: {
      sendResponse(socket, _callbackUuid, { error: '未知的消息类型' });
    }
  }
}

// 启动工具进程
function startWorker({ workerId, command, args, env, owner }, restartCount = 0) {
  const noAutoRestartExitCodeSet = new Set([0]);
  (env.GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE ?? '')
    .split(',')
    .map(n => parseInt(n))
    .forEach(n => noAutoRestartExitCodeSet.add(n))

  const taskId = createTaskId();
  console.log(`启动工具进程: ${workerId} (task ${taskId})${restartCount > 0 ? ` (重启第${restartCount}次)` : ''}`);
  // 添加参数使工具进程在后台运行，不显示 UI
  // 自成一个可整体终止的单位：任务派生的浏览器不是守护进程的子进程，
  // 只杀 worker 会留下浏览器残骸。

  // P6 pluggable-runner-runtime: 读 runtime.json，非默认 kind 时覆盖 command/env
  // 默认 electron 分支 → 不改任何东西（与变更前逐字节一致，D1 原则）
  try {
    const runtimeHome = process.env.GEEKGEEKRUN_HOME
      || path.join(osModule.homedir(), '.geekgeekrun')
    const runtimeFile = path.join(runtimeHome, 'config', 'runtime.json')
    if (fs.existsSync(runtimeFile)) {
      const cfg = JSON.parse(fs.readFileSync(runtimeFile, 'utf-8'))
      const kind = cfg && cfg.kind
      if (kind && kind !== 'electron') {
        const execPath = cfg.path
        if (execPath && fs.existsSync(execPath)) {
          const mergedEnv = { ...env }
          let baseArgs = args
          if (kind === 'deno') {
            // Deno 默认拒绝文件/网络访问，先放开全部（D4：后续 P8 原生依赖移除后细化）
            baseArgs = ['run', '--allow-all'].concat(args)
          }
          console.log(`[runtime] ${kind}: using ${execPath}`)
          command = execPath
          args = baseArgs
          env = mergedEnv
        }
      }
    }
  } catch (e) {
    console.warn('[runtime] parse runtime.json failed, fallback to default:', e.message)
  }

  const workerProcess = spawnInOwnGroup(command, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ...env,
      GEEKGEEKRUND_WORKER_ID: workerId,
      // 这一次运行的身份。任务可把它嵌进浏览器的 --user-data-dir，作为进程组
      // 之外的第三道兜底：即便组机制失效，也还能按命令行匹配定位到残骸。
      GEEKGEEKRUND_TASK_ID: taskId,
      GEEKGEEKRUND_RESTART_COUNT: restartCount.toString(),
    }
  });

  let output = '';
  workerProcess.stdout.on('data', (data) => {
    output += data.toString();
    console.log(`工具进程 ${workerId} 输出:`, data.toString().trim());
  });

  workerProcess.stderr.on('data', (data) => {
    console.error(`工具进程 ${workerId} 错误:`, data.toString().trim());
  });

  workerProcess.on('exit', (code, signal) => {
    console.log(`工具进程 ${workerId} 退出，代码: ${code}, 信号: ${signal}`);
    const workerInfo = pidToProcessInfoMap.get(workerProcess.pid)
    if (workerInfo) {
      pidToProcessInfoMap.delete(workerProcess.pid)
      // 关闭工具进程的TCP连接
      if (workerInfo.socket) {
        workerInfo.socket.destroy();
      }
      
      // 停止意图有两级：针对**这一次运行**的（taskId，stopWorker 打的）与针对
      // **还没起来的那一类任务**的（workerId，start 抢跑竞态用的）。分开之后，
      // 「停止后立刻再运行」不会被上一次的标记误伤。
      const isStopped = stoppedTaskIds.has(taskId) || stoppedWorkers.has(workerId);

      // 是否重启，由**退出原因**决定，而不是退出码。
      // 用户主动停止排在任务上报之前——被强杀的任务没机会上报，若等它上报就会
      // 落到「未上报崩溃」（可重启），表现为「点了停止，任务却自己又起来了」。
      const reason = protocol.resolveExitReason({
        taskId,
        exitCode: code,
        wasStoppedByUser: isStopped,
        report: exitReports.get(taskId) ?? null
      });
      // 兼容路径：`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 仍被尊重。
      //
      // 保留它而不是直接丢掉，是因为「原因判定」与「注入的码集合」在自定义码上
      // 可能给出不同结论（注入 99 时旧行为是不重启，而 99 反查不到原因、按默认
      // 视为可重启）。今天没有人注入自定义码，但兼容期内不该悄悄改变它的语义。
      // 该集合的注入在本变更中移除，解析留到 P8 一并删。
      const shouldRestart = reason.restartable && !noAutoRestartExitCodeSet.has(code);
      if (reason.source === 'reported' && !protocol.EXIT_REASON[reason.code]) {
        console.warn(
          `[exit-reason] 任务 ${workerId} 上报了未登记的原因「${reason.code}」，` +
            `按默认规则视为可重启。若这是拼写错误，它会导致反复重启。`
        );
      }
      console.log(
        `工具进程 ${workerId} 退出原因: ${reason.code}（${reason.source}），` +
          `可重启=${reason.restartable}`
      );

      // 使用当前的 restartCount 加1，而不是从 workerInfo 中取（因为可能已经被删除）
      const restartCount = (workerInfo.restartCount || 0) + 1;

      stoppedTaskIds.delete(taskId);
      exitReports.delete(taskId);
      ownership.release(taskId);

      // 这一条退出是否仍代表该 workerId 当前的实例？
      //
      // 「停止后立刻再运行」会让新实例先入表，随后旧实例的 SIGTERM 才真正生效。
      // 此前这里无条件 `workers.delete(workerId)`，于是旧实例的退出把**新实例**
      // 从表里抹掉了——界面上表现为「点了运行，进程在跑，但状态显示没在跑」。
      // taskId 正是为分辨这种情形而引入的。
      const isCurrentInstance = workers.get(workerId) === workerInfo;
      if (isCurrentInstance) {
        workers.delete(workerId);
      } else {
        console.log(`工具进程 ${workerId} 的旧实例(task ${taskId})退出，已有新实例接管，不动其状态`);
      }
      
      // 通知GUI客户端工具进程已退出
      broadcastToGUI({
        type: 'worker-exited',
        workerId: workerId,
        taskId,
        code: code,
        signal: signal,
        // 退出原因随广播带出：界面因此能直接呈现「为什么」，而不是一个需要查表的数字
        reason: {
          code: reason.code,
          message: reason.message,
          detail: reason.detail,
          source: reason.source
        },
        restarting: shouldRestart && !isStopped,
        restartCount: restartCount
      });
      
      // 如果进程意外退出（非正常停止），且不在停止列表中，自动重启。
      // 旧实例的退出不得触发重启——新实例已经在跑了。
      if (shouldRestart && !isStopped && isCurrentInstance) {
        console.log(`工具进程 ${workerId} 意外退出，准备重启 (第${restartCount}次)`);
        
        // 延迟重启，避免频繁重启
        setTimeout(() => {
          // 再次检查：确保worker不在停止列表中，且当前没有运行
          if (!workers.has(workerId) && !stoppedWorkers.has(workerId)) {
            startWorker({ workerId, command, args, env, owner }, restartCount);
          } else if (stoppedWorkers.has(workerId)) {
            console.log(`工具进程 ${workerId} 在重启前被标记为停止，取消重启`);
            // 从停止列表中移除，因为已经处理完毕
            stoppedWorkers.delete(workerId);
            broadcastToGUI({
              type: 'worker-exited',
              workerId: workerId,
              code: code,
              signal: signal,
              restarting: false,
              restartCount: restartCount
            });
          }
        }, 2000);
      } else if (stoppedWorkers.has(workerId)) {
        // 如果是在停止列表中，清理标记
        console.log(`工具进程 ${workerId} 已停止，清理停止标记`);
        stoppedWorkers.delete(workerId);
      }
    } else {
      // 如果workerInfo不存在，可能是已经被stopWorker删除
      // 检查停止列表，如果在则清理
      if (stoppedWorkers.has(workerId)) {
        stoppedWorkers.delete(workerId);
      }
    }
  });

  workerProcess.on('error', (err) => {
    console.log(err)
  })

  const workerInfo = {
    process: workerProcess,
    status: 'running',
    startTime: Date.now(),
    restartCount, // 使用传入的重启次数
    runtimeStorage: {
      stepStatusMapByStepId: {}
    },
    // socket: null, // 工具进程的TCP连接，稍后由工具进程注册
    // lastHeartbeat: null,
    command,
    args,
    env,
    workerId,
    // 这一次运行的身份。workerId 只回答「这是哪一类任务」，taskId 回答
    // 「这是哪一次运行」——停止意图与归属都认后者。
    taskId,
    owner,
  }
  workers.set(workerId, workerInfo);
  pidToProcessInfoMap.set(workerProcess.pid, workerInfo);
  ownership.assign(taskId, owner);
  // 定期发送状态更新
  broadcastStatus();
  return taskId;
}

// 停止工具进程
function stopWorker(workerId) {
  const workerInfo = workers.get(workerId);

  if (workerInfo) {
    // 有在跑的实例：停止意图记在**这一次运行**上。此前记在 workerId 上，于是
    // 「停止后立刻再运行」会被上一次的标记当成抢跑竞态而取消——点了运行却
    // 什么都没发生。
    stoppedTaskIds.add(workerInfo.taskId);
    console.log(`停止工具进程: ${workerId} (task ${workerInfo.taskId})`);
  } else {
    // 没有在跑的实例：这是「停止先于启动到达」的抢跑竞态，只能按 workerId 记，
    // 由 start-worker 侧消费掉。
    stoppedWorkers.add(workerId);
    console.log(`停止工具进程: ${workerId} (尚未在运行，已记入抢跑标记)`);
  }
  if (!workerInfo) {
    console.log(`工具进程 ${workerId} 不存在，但已标记为停止（防止重启）`);
    // 通知GUI客户端
    broadcastToGUI({
      type: 'worker-disconnected',
      workerId: workerId,
      message: `工具进程 ${workerId} 已停止`
    });
    // 延迟发送状态更新
    setTimeout(() => broadcastStatus(), 500);
    return;
  }
  
  // 关闭工具进程的TCP连接
  if (workerInfo.socket) {
    workerInfo.socket.destroy();
  }
  
  // 先礼后兵：给任务时间自己关掉浏览器并上报，超过宽限期仍在就强杀整组。
  const taskId = workerInfo.taskId;
  stopWithEscalation(workerInfo.process, {
    onEscalate: (path) => {
      console.log(`工具进程 ${workerId} 未在宽限期内退出，已按 ${path} 强制终止`);
      // 第三道兜底：进程组也没带走的（建组失败、被重新 reparent……），
      // 按任务留在命令行里的 taskId 标记再扫一遍。
      const swept = killProcessesMatching(taskId);
      if (swept.length) {
        console.log(`工具进程 ${workerId} 按 taskId 标记清掉残骸: ${swept.join(', ')}`);
      }
    }
  });
  workers.delete(workerId);
  
  // 通知GUI客户端
  broadcastToGUI({
    type: 'worker-disconnected',
    workerId: workerId,
    message: `工具进程 ${workerId} 已断开`
  });
  
  // 延迟发送状态更新
  setTimeout(() => broadcastStatus(), 500);
}

// 获取所有工具进程状态
function getWorkersStatus() {
  const status = [];
  for (const [workerId, workerInfo] of workers.entries()) {
    status.push({
      workerId,
      status: workerInfo.status,
      uptime: Date.now() - workerInfo.startTime,
      restartCount: workerInfo.restartCount || 0,
      runtimeStorage: workerInfo.runtimeStorage || {},
      // connected: workerInfo.socket !== null && !workerInfo.socket.destroyed,
      // lastHeartbeat: workerInfo.lastHeartbeat,
      command: workerInfo.command,
      args: workerInfo.args,
      pid: workerInfo.process?.pid,
      // 最新截图（通常是 data URL 或 base64 字符串），以及截图时间
      screenshot: workerInfo.latestScreenshot ?? null,
      screenshotAt: workerInfo.latestScreenshotAt ?? null,
    });
  }
  return status;
}

// 广播状态更新给所有GUI客户端
function broadcastStatus() {
  const status = getWorkersStatus();
  broadcastToGUI({
    type: 'status',
    workers: status
  });
}

// 广播消息给所有GUI客户端
function broadcastToGUI(message) {
  userProcessClients.forEach(socket => {
    if (!socket.destroyed) {
      try {
        sendResponse(socket, null, message);
      } catch (e) {
        console.error('广播消息失败:', e);
        userProcessClients.delete(socket);
      }
    }
  });
}

// 发送响应
function sendResponse(socket, _callbackUuid, response) {
  try {
    socket.write(JSON.stringify({
      ...response,
      _callbackUuid
    }) + '\n');
  } catch (e) {
    console.error('发送响应失败:', e);
  }
}

// 启动服务器（先等协议模块就绪——退出判定要用它，而那时还不可能有任何任务）
protocolReady.then(() => new Promise((resolve, reject) => {
  server.once('error', (err) => {
    ipcWritePipe.write(
      JSON.stringify({ type: 'DAEMON_FATAL', error: err }),
      (err) => void err
    )
    reject(err)
  })
  server.listen(ipcSocketPath, (err) => {
    console.log(`守护进程服务器运行在端口 ${ipcSocketPath}`);
    ipcWritePipe.write(
      JSON.stringify({ type: 'DAEMON_READY' }),
      (err) => void err
    )
    if (!err) {
      resolve(true)
    }
    else {
      reject(err)
    }
  });
}))

// 优雅关闭
process.on('SIGTERM', () => {
  console.log('收到SIGTERM信号，正在关闭所有工具进程...');
  for (const [, workerInfo] of workers.entries()) {
    killTree(workerInfo.process, 'SIGTERM');
  }
  server.close(() => {
    console.log('守护进程已关闭');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('收到SIGINT信号，正在关闭所有工具进程...');
  for (const [, workerInfo] of workers.entries()) {
    killTree(workerInfo.process, 'SIGTERM');
  }
  server.close(() => {
    console.log('守护进程已关闭');
    process.exit(0);
  });
});
