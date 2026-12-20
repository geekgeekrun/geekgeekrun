export declare const KNOWN_WORKER_MODES: readonly [
  'geekAutoStartWithBossMain',
  'readNoReplyAutoReminderMain'
]

export type KnownWorkerMode = (typeof KNOWN_WORKER_MODES)[number]

export declare function isKnownWorkerMode(mode: unknown): mode is KnownWorkerMode
