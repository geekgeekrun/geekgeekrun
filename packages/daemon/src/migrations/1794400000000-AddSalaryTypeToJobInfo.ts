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
 * `job_info` 记录页面薪酬的计时方式与原始文案。
 *
 * - `salaryType`：1=K/月、2=元/月、3=元/周、4=元/天、5=元/时；null 为历史数据或无法归类；
 * - `salaryDesc`：页面原始薪酬文案，供无法解析时回显。
 *
 * 三个 `V*` 视图都 `SELECT job_info.*`，SQLite 在创建视图时就把列展开固定下来，
 * 底层加列不会自动出现在旧视图里。因此必须先摘掉全部视图，改表后再重建。
 */
export class AddSalaryTypeToJobInfo1794400000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const dataSource = queryRunner.connection as DataSource

    for (const EntityDefinition of ViewEntities) {
      const viewMetadata = dataSource.getMetadata(EntityDefinition)
      await queryRunner.query(`DROP VIEW IF EXISTS "${viewMetadata.tableName}"`)
    }

    if (await queryRunner.hasTable('job_info')) {
      if (!(await queryRunner.hasColumn('job_info', 'salaryType'))) {
        await queryRunner.addColumn(
          'job_info',
          new TableColumn({
            name: 'salaryType',
            type: 'integer',
            isNullable: true
          })
        )
      }
      if (!(await queryRunner.hasColumn('job_info', 'salaryDesc'))) {
        await queryRunner.addColumn(
          'job_info',
          new TableColumn({
            name: 'salaryDesc',
            type: 'varchar',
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
