import { DataSource, MigrationInterface, QueryRunner, TableColumn } from 'typeorm'
import { VBossLibrary } from '../entities/VBossLibrary.js'
import { VChatStartupLog } from '../entities/VChatStartupLog.js'
import { VCompanyLibrary } from '../entities/VCompanyLibrary.js'
import { VJobLibrary } from '../entities/VJobLibrary.js'
import { VMarkAsNotSuitLog } from '../entities/VMarkAsNotSuitLog.js'

const ViewEntities = [
  VBossLibrary,
  VChatStartupLog,
  VCompanyLibrary,
  VJobLibrary,
  VMarkAsNotSuitLog
]

/**
 * AI 匹配记录 + 开聊/标记记录上的匹配来源。
 *
 * - `ai_match_record`：每次 AI 对职位做出「合适/不合适」判定时落一条，
 *   `encryptJobId` 建索引；`matchScore` 非空，模型没给评分时存 -1。
 * - `chat_startup_log` / `mark_as_not_suit_log` 增加 `matchMethod`（枚举）
 *   与 `aiMatchRecordId`（逻辑外键）。历史数据两列均为 NULL。
 *
 * 给日志表加列后必须重建依赖它们的视图，否则 VChatStartupLog /
 * VMarkAsNotSuitLog 不会带出新字段。
 */
export class AddAiMatchRecordAndMatchMethod1793000000000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    const dataSource = queryRunner.connection as DataSource

    for (const EntityDefinition of ViewEntities) {
      const viewMetadata = dataSource.getMetadata(EntityDefinition)
      await queryRunner.query(`DROP VIEW IF EXISTS "${viewMetadata.tableName}"`)
    }

    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "ai_match_record" (` +
        `"id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, ` +
        `"encryptJobId" varchar NOT NULL, ` +
        `"matchScore" integer NOT NULL, ` +
        `"explain" text, ` +
        `"reason" text, ` +
        `"thinkingContent" text, ` +
        `"date" datetime);`
    )
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_match_record_encryptJobId" ` +
        `ON "ai_match_record" ("encryptJobId");`
    )

    for (const table of ['chat_startup_log', 'mark_as_not_suit_log']) {
      if (!(await queryRunner.hasTable(table))) continue
      if (!(await queryRunner.hasColumn(table, 'matchMethod'))) {
        await queryRunner.addColumn(
          table,
          new TableColumn({
            name: 'matchMethod',
            type: 'int',
            isNullable: true
          })
        )
      }
      if (!(await queryRunner.hasColumn(table, 'aiMatchRecordId'))) {
        await queryRunner.addColumn(
          table,
          new TableColumn({
            name: 'aiMatchRecordId',
            type: 'int',
            isNullable: true
          })
        )
      }
    }

    for (const EntityDefinition of ViewEntities) {
      const viewMetadata = dataSource.getMetadata(EntityDefinition)
      let expression = viewMetadata.expression
      if (typeof expression === 'function') {
        expression = expression(dataSource).getQuery()
      }
      await queryRunner.query(`CREATE VIEW "${viewMetadata.tableName}" AS ${expression}`)
    }
  }

  public async down(): Promise<void> {}
}
