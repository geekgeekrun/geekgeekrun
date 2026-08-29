export declare const CLIENT_MESSAGE: Readonly<{
  PING: 'ping'
  USER_PROCESS_REGISTER: 'user-process-register'
  CHECK_SHOULD_EXIT: 'check-should-exit'
  START_WORKER: 'start-worker'
  STOP_WORKER: 'stop-worker'
  GET_STATUS: 'get-status'
  WORKER_TO_GUI_MESSAGE: 'worker-to-gui-message'
  WORKER_SCREENSHOT: 'worker-screenshot'
}>

export declare const DAEMON_BROADCAST: Readonly<{
  WORKER_EXITED: 'worker-exited'
  WORKER_DISCONNECTED: 'worker-disconnected'
}>
