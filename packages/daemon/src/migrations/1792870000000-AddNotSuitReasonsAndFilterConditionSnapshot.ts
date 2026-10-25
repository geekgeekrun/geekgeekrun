import { DataSource, MigrationInterface, QueryRunner, Table, TableColumn } from 'typeorm'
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
 * 不合适的「全部原因」+「筛选条件快照」。
 *
 * - mark_as_not_suit_log.notSuitReasons：JSON 数组，记录本次命中的全部原因；
 *   旧的 markReason 保留为实际执行标记的主原因。
 * - mark_as_not_suit_log.filterConditionSnapshotId：指向快照 id。
 * - filter_condition_snapshot：按内容 sha256 去重，同一份筛选条件只存一份。
 *
 * SQLite 的视图在加列后必须重建，否则 VMarkAsNotSuitLog 里看不到新字段。
 */
export class AddNotSuitReasonsAndFilterConditionSnapshot1792870000000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const EntityDefinition of ViewEntities) {
      const dataSource = queryRunner.connection as DataSource
      const viewMetadata = dataSource.getMetadata(EntityDefinition)
      await queryRunner.query(`DROP VIEW IF EXISTS "${viewMetadata.tableName}"`)
    }

    if (await queryRunner.hasTable('mark_as_not_suit_log')) {
      if (!(await queryRunner.hasColumn('mark_as_not_suit_log', 'notSuitReasons'))) {
        await queryRunner.addColumn(
          'mark_as_not_suit_log',
          new TableColumn({
            name: 'notSuitReasons',
            type: 'varchar',
            isNullable: true
          })
        )
      }
      if (
        !(await queryRunner.hasColumn('mark_as_not_suit_log', 'filterConditionSnapshotId'))
      ) {
        await queryRunner.addColumn(
          'mark_as_not_suit_log',
          new TableColumn({
            name: 'filterConditionSnapshotId',
            type: 'varchar',
            isNullable: true
          })
        )
      }
    }

    if (!(await queryRunner.hasTable('filter_condition_snapshot'))) {
      await queryRunner.createTable(
        new Table({
          name: 'filter_condition_snapshot',
          columns: [
            { name: 'id', type: 'varchar', isPrimary: true, isNullable: false },
            { name: 'content', type: 'text', isNullable: false },
            { name: 'createdAt', type: 'datetime', isNullable: false }
          ]
        })
      )
    }

    for (const EntityDefinition of ViewEntities) {
      const dataSource = queryRunner.connection as DataSource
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
