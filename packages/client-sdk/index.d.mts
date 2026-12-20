export declare class DaemonRequestError extends Error {
  status?: number
}

export interface PagedResult<T = Record<string, unknown>> {
  data: T[]
  pageNo: number
  totalItemCount: number
}

export type FilterAssetKind = 'prompt' | 'regex' | 'search'
export type FilterLibraryScope = 'history' | 'favorite'

export interface FilterAsset {
  id: string
  kind: FilterAssetKind
  content: string | Record<string, unknown>
  createdAt: string
  updatedAt: string
  lastUsedAt: string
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
  listFilterAssets(
    scope: FilterLibraryScope,
    kind: FilterAssetKind,
    limit?: number
  ): Promise<FilterAsset[]>
  saveFilterAsset(
    scope: FilterLibraryScope,
    kind: FilterAssetKind,
    content: string | Record<string, unknown>
  ): Promise<FilterAsset>
  useFilterAsset(scope: FilterLibraryScope, id: string): Promise<FilterAsset>
  deleteFilterAsset(scope: FilterLibraryScope, id: string): Promise<{ ok: true }>
  createRunRecord<T = Record<string, unknown>>(): Promise<T>
  health(): Promise<{ ok: boolean; pid: number; version: string; uptimeMs: number }>
}

export declare function createDaemonClient(params: {
  endpoint: string
  token: string
  fetchImpl?: typeof fetch
}): DaemonClient
