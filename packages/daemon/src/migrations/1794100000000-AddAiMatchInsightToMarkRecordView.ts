import { DataSource, MigrationInterface, QueryRunner } from 'typeorm'
import { VMarkAsNotSuitLog } from '../entities/VMarkAsNotSuitLog.js'

/**
 * 标记不合适记录带出 AI 判定详情（「AI见解」悬浮提示）。
 *
 * `VMarkAsNotSuitLog` 之前只有 `aiMatchRecordId`；界面要展示 AI 给出的
 * 匹配度 / 见解 / 理由，需要在视图里 LEFT JOIN `ai_match_record`。
 * SQLite 的视图加列必须重建，否则已升级过的库看不到新字段。
 *
 * 新库不需要这一步也能拿到：此前重建视图的迁移（1793000000000）用的是
 * **当前**实体表达式，那时 `ai_match_record` 表已经建好。这里只补老库。
 */
export class AddAiMatchInsightToMarkRecordView1794100000000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    const dataSource = queryRunner.connection as DataSource
    const viewMetadata = dataSource.getMetadata(VMarkAsNotSuitLog)
    await queryRunner.query(`DROP VIEW IF EXISTS "${viewMetadata.tableName}"`)
    let expression = viewMetadata.expression
    if (typeof expression === 'function') {
      expression = expression(dataSource).getQuery()
    }
    await queryRunner.query(`CREATE VIEW "${viewMetadata.tableName}" AS ${expression}`)
  }

  public async down(): Promise<void> {}
}
