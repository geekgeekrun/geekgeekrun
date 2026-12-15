import createDbWorker from './worker/index?nodeWorker&url'
import { type Worker } from 'node:worker_threads'
import { randomUUID } from 'node:crypto'
import type {
  RunDataDeleteReq,
  RunDataDistinctReq,
  RunDataImportReq,
  RunDataPageQuery,
  RunDataQuery,
  RunDataStatsReq
} from '../../../../../common/run-data'

let worker: Worker | null = null
let workerExitCode: number | null = null
export const initDbWorker = () => {
  if (!worker || typeof workerExitCode === 'number') {
    worker = createDbWorker()
    workerExitCode = null
    return new Promise((resolve, reject) => {
      worker!.once('exit', (exitCode) => {
        workerExitCode = exitCode
        worker = null
      })
      worker!.on('message', function handler(data) {
        if (data.type === 'DB_INIT_SUCCESS') {
          resolve(worker)
          // attach more event
          worker?.off('message', handler)
        } else if (data.type === 'DB_INIT_FAIL') {
          reject(data.error)
          worker?.terminate()
          worker?.off('message', handler)
          worker = null
        }
      })
    })
  } else {
    return worker
  }
}

interface WorkerReply<T> {
  data?: T
  error?: string
}

const createWorkerPromise = async <T = unknown>(data: { type: string; [key: string]: unknown }): Promise<WorkerReply<T>> => {
  await initDbWorker()
  const uuid = randomUUID()
  worker!.postMessage({
    _uuid: uuid,
    ...data
  })
  return new Promise((resolve) => {
    worker!.on('message', function handler(data) {
      const { _uuid, ...payload } = data ?? {}
      if (_uuid === uuid) {
        resolve(payload)
        worker?.off('message', handler)
      }
    })
  })
}

export const getJobHistoryByEncryptId = async (encryptJobId) => {
  const res = await createWorkerPromise<unknown[]>({
    type: 'getJobHistoryByEncryptId',
    encryptJobId
  })
  return res
}

export const saveAndGetCurrentRunRecord = async () => {
  const res = await createWorkerPromise<{ id: number }>({
    type: 'saveAndGetCurrentRunRecord'
  })
  if (res.error) throw new Error(res.error)
  if (!res.data || !Number.isSafeInteger(res.data.id) || res.data.id < 1) {
    throw new Error('未能创建有效的任务记录，任务未启动')
  }
  return res
}

export const saveRunConfigSnapshot = async (payload: { runRecordId: number; config: unknown }) => {
  await runDataWorkerCall('saveRunConfigSnapshot', payload)
}

export const getRunConfigSnapshot = async (payload: { runRecordId: number }) => {
  const res = await runDataWorkerCall('getRunConfigSnapshot', payload)
  return res.data ?? null
}

// run-data handlers reject when the worker reports an error, so ipcRenderer.invoke rejects too
const runDataWorkerCall = async (type: string, payload: object) => {
  const res = (await createWorkerPromise({ ...payload, type })) as {
    data?: unknown
    error?: string
  }
  if (res.error) {
    throw new Error(res.error)
  }
  return res
}

export const queryRunData = (payload: RunDataPageQuery) =>
  runDataWorkerCall('queryRunData', payload)

export const queryAllRunData = (payload: RunDataQuery) =>
  runDataWorkerCall('queryAllRunData', payload)

export const getRunDataDistinctValues = (payload: RunDataDistinctReq) =>
  runDataWorkerCall('getRunDataDistinctValues', payload)

export const getRunDataStats = (payload: RunDataStatsReq) =>
  runDataWorkerCall('getRunDataStats', payload)

export const getJobSummary = (payload: RunDataQuery) => runDataWorkerCall('getJobSummary', payload)
export const getJobRunComparison = (payload: { runRecordId: number; baselineRunId?: number }) =>
  runDataWorkerCall('getJobRunComparison', payload)
export const listComparableBaselineRuns = (payload: { runRecordId: number; limit?: number }) =>
  runDataWorkerCall('listComparableBaselineRuns', payload)

export const deleteRunData = (payload: RunDataDeleteReq) =>
  runDataWorkerCall('deleteRunData', payload)

export const importRunData = (payload: RunDataImportReq) =>
  runDataWorkerCall('importRunData', payload)

export const listFavoriteFolders = () => runDataWorkerCall('listFavoriteFolders', {})
export const createFavoriteFolder = (payload: { name: string }) =>
  runDataWorkerCall('createFavoriteFolder', payload)
export const renameFavoriteFolder = (payload: { id: number; name: string }) =>
  runDataWorkerCall('renameFavoriteFolder', payload)
export const deleteFavoriteFolder = (payload: { id: number }) =>
  runDataWorkerCall('deleteFavoriteFolder', payload)
export const addFavoriteJobs = (payload: { folderId: number; jobIds: string[] }) =>
  runDataWorkerCall('addFavoriteJobs', payload)
export const countJobStatusPollTargets = () => runDataWorkerCall('countJobStatusPollTargets', {})
export const backupDatabase = (payload: { dir: string; mode: string; keep: number }) =>
  runDataWorkerCall('backupDatabase', payload) as Promise<{
    data: { file: string; name: string; size: number; removed: string[] }
  }>
export const copyDatabase = (payload: { destPath: string }) =>
  runDataWorkerCall('copyDatabase', payload) as Promise<{ data: { file: string; size: number } }>
