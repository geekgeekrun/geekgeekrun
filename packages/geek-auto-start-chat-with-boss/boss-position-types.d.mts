export interface BossPositionTypeNode {
  code: number
  name: string
  subLevelModelList?: BossPositionTypeNode[]
}

export interface BossPositionTypeFlatItem {
  code: number
  name: string
  path: string[]
  depth: number
  node: BossPositionTypeNode
}

export declare const BOSS_POSITION_TYPES: ReadonlyArray<BossPositionTypeNode>
export declare const BOSS_POSITION_TYPE_STATS: {
  total: number
  topLevel: number
  uniqueNames: number
  maxDepth: number
}
export declare function normalizeBossPositionTypes(nodes: unknown): BossPositionTypeNode[]
export declare function flattenBossPositionTypes(
  tree?: ReadonlyArray<BossPositionTypeNode>
): BossPositionTypeFlatItem[]
export declare function collectBossPositionTypeNames(
  nodes?: ReadonlyArray<BossPositionTypeNode> | BossPositionTypeNode
): string[]
export declare function findBossPositionTypeNodesByName(name: unknown): BossPositionTypeNode[]
export declare function findCommonBossPositionTypeAncestorName(names?: Iterable<unknown>): string
export declare function findBossPositionTypeNodeByCode(code: unknown): BossPositionTypeNode | null
export declare function collectBossPositionTypeNamesByCodes(codes?: Iterable<unknown>): string[]
export declare function escapeRegExpLiteral(value: unknown): string
export declare function buildJobTypeRegExpFromNames(names?: Iterable<unknown>): string
export declare function buildJobTypeRegExpFromSelection(codes?: Iterable<unknown>): string
export declare function buildBossJobTypeCatalogText(): string
