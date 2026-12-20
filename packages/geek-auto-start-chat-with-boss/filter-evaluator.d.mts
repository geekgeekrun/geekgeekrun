export declare const FILTER_REASON_LABELS: Record<string, string>
export interface FilterReason {
  code: string
  label: string
  detail: string
}
export interface FilterSkip {
  code: string
  label: string
}
export declare function evaluateJobForRegexFilters(params: {
  job: Record<string, unknown>
  config?: Record<string, unknown>
  skipMissingFields?: boolean
}): { matched: boolean; reasons: FilterReason[]; skipped: FilterSkip[] }
