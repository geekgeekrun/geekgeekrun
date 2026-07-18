import 'reflect-metadata'
import { getMetadataArgsStorage, type DataSource } from 'typeorm'
// Importing index registers every entity's columns into the global
// getMetadataArgsStorage() as a side effect of decorator evaluation.
import { initDb } from '../src/index'

/**
 * Explicit reflected-type overrides for columns whose TypeScript type is a
 * union (e.g. `Date | null`, `'text' | 'image'`). `tsc`'s emitDecoratorMetadata
 * strips `null`/`undefined` and collapses string-literal unions, so it emits
 * `Date` / `String`; esbuild (used by Vitest) instead emits `Object`, which
 * TypeORM rejects. Keyed by `EntityName.propertyName`.
 */
const UNION_COLUMN_TYPE_OVERRIDES: Record<string, unknown> = {
  'ChatMessageRecord.time': Date,
  'ChatMessageRecord.type': String,
  'ChatMessageRecord.style': String,
}

/**
 * Test-only workaround for esbuild's limited `emitDecoratorMetadata` support.
 *
 * Two cases differ from `tsc` (which the production build uses):
 *  - Enum-typed columns get the enum *object* as their reflected `design:type`
 *    instead of `Number`. All enum columns here are numeric, so → `Number`.
 *  - Union-typed columns (`Date | null`, string-literal unions) get `Object`
 *    instead of the collapsed base type; handled via the explicit map above.
 *
 * This mutates only the in-memory TypeORM metadata during tests. Product source
 * and tsconfig are untouched.
 */
export function patchColumnMetadataForEsbuild(): void {
  for (const column of getMetadataArgsStorage().columns) {
    const options = column.options as { type?: unknown }
    if (!options) continue
    const key = `${(column.target as { name?: string }).name}.${column.propertyName}`
    if (key in UNION_COLUMN_TYPE_OVERRIDES) {
      options.type = UNION_COLUMN_TYPE_OVERRIDES[key]
    } else if (typeof options.type === 'object' && options.type !== null) {
      // reflected enum object -> numeric column
      options.type = Number
    }
  }
}

/** Create and initialize a DataSource (runs migrations) for tests. */
export async function createDb(dbFilePath = ':memory:'): Promise<DataSource> {
  patchColumnMetadataForEsbuild()
  return initDb(dbFilePath)
}
