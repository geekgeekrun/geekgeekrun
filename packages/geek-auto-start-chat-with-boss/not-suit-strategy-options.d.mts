export interface NotSuitStrategyOption {
  value: number
  name: string
  shortName: string
}

export interface NotSuitScopeOption {
  value: number
  name: string
  shortName: string
}

export type NotSuitConfig = Record<string, number>

export declare const NOT_SUIT_STRATEGY_OPTIONS: readonly NotSuitStrategyOption[]
export declare const NOT_SUIT_SCOPE_OPTIONS: readonly NotSuitScopeOption[]
export declare const NOT_SUIT_CONFIG_FIELD_KEYS: readonly string[]
export declare const NOT_SUIT_CONFIG_DEFAULTS: Readonly<NotSuitConfig>
export declare function isMarkStrategy(value: unknown): boolean
export declare function normalizeNotSuitConfig(source?: Record<string, unknown>): NotSuitConfig
export declare function pickNotSuitConfig(form?: Record<string, unknown>): NotSuitConfig
export declare function getNotSuitStrategyOption(value: unknown): NotSuitStrategyOption | null
export declare function getNotSuitScopeOption(value: unknown): NotSuitScopeOption | null
