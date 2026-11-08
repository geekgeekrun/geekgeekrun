import { DataSource, MigrationInterface, QueryRunner } from 'typeorm'
import { VChatStartupLog } from '../entities/VChatStartupLog.js'

/**
 * 开聊记录带出 AI 判定详情（「AI匹配度」入口与悬浮详情）。
 *
 * `VChatStartupLog` 之前只有 `aiMatchRecordId`；界面要展示 AI 给出的
 * 匹配度 / 见解 / 理由，需要在视图里 LEFT JOIN `ai_match_record`。
 * SQLite 的视图加列必须重建，否则已升级过的库看不到新字段。
 *
 * 新库不需要这一步也能拿到：此前重建视图的迁移（1793000000000）用的是
 * **当前**实体表达式，那时 `ai_match_record` 表已经建好。这里只补老库。
 */
export class AddAiMatchInsightToChatRecordView1794200000000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    const dataSource = queryRunner.connection as DataSource
    const viewMetadata = dataSource.getMetadata(VChatStartupLog)
    await queryRunner.query(`DROP VIEW IF EXISTS "${viewMetadata.tableName}"`)
    let expression = viewMetadata.expression
    if (typeof expression === 'function') {
      expression = expression(dataSource).getQuery()
    }
    await queryRunner.query(`CREATE VIEW "${viewMetadata.tableName}" AS ${expression}`)
  }

  public async down(): Promise<void> {}
}
