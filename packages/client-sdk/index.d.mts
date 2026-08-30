export declare class DaemonRequestError extends Error {
  status?: number
}

export interface PagedResult<T = Record<string, unknown>> {
  data: T[]
  pageNo: number
  totalItemCount: number
}

export type RecordQueryName =
  | 'autoStartChatRecord'
  | 'markAsNotSuitRecord'
  | 'jobLibrary'
  | 'companyLibrary'
  | 'bossLibrary'

export interface DaemonClient {
  queryRecords<T = Record<string, unknown>>(
    name: RecordQueryName,
    paging?: { pageNo?: number; pageSize?: number }
  ): Promise<PagedResult<T>>
  getJobHistoryByEncryptId<T = Record<string, unknown>>(encryptJobId: string): Promise<T[]>
  createRunRecord<T = Record<string, unknown>>(): Promise<T>
  health(): Promise<{ ok: boolean; pid: number; version: string; uptimeMs: number }>
}

export declare function createDaemonClient(params: {
  endpoint: string
  token: string
  fetchImpl?: typeof fetch
}): DaemonClient
