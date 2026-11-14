import { DataSource, MigrationInterface, QueryRunner, TableColumn } from 'typeorm'
import { VChatStartupLog } from '../entities/VChatStartupLog.js'

/**
 * 开聊记录带出「开聊时的筛选条件」。
 *
 * - `chat_startup_log` 增加 `filterConditionSnapshotId`，与 `mark_as_not_suit_log`
 *   共用 `filter_condition_snapshot` 的按内容 hash 去重；
 * - `VChatStartupLog` 视图 LEFT JOIN `filter_condition_snapshot`，带出 content，
 *   记录页可以像标记记录一样回看当时生效的筛选条件。
 * SQLite 的视图加列必须重建，否则已升级过的库看不到新字段。
 */
export class AddFilterConditionToChatRecord1794300000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const dataSource = queryRunner.connection as DataSource
    const viewMetadata = dataSource.getMetadata(VChatStartupLog)
    // SQLite 的 ADD COLUMN 走「建临时表 → 拷数据 → 删原表 → 改名」，
    // 删/改表时会被依赖它的视图拦住（no such table）。必须先摘掉视图再改表。
    await queryRunner.query(`DROP VIEW IF EXISTS "${viewMetadata.tableName}"`)

    if (await queryRunner.hasTable('chat_startup_log')) {
      if (!(await queryRunner.hasColumn('chat_startup_log', 'filterConditionSnapshotId'))) {
        await queryRunner.addColumn(
          'chat_startup_log',
          new TableColumn({
            name: 'filterConditionSnapshotId',
            type: 'varchar',
            isNullable: true
          })
        )
      }
    }

    let expression = viewMetadata.expression
    if (typeof expression === 'function') {
      expression = expression(dataSource).getQuery()
    }
    await queryRunner.query(`CREATE VIEW "${viewMetadata.tableName}" AS ${expression}`)
  }

  public async down(): Promise<void> {}
}
