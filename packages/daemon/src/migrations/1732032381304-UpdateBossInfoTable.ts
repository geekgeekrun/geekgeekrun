import { DataSource, MigrationInterface, QueryRunner, TableColumn } from "typeorm";
import { VBossLibrary } from "../entities/VBossLibrary.js";
import { VChatStartupLog } from "../entities/VChatStartupLog.js";
import { VCompanyLibrary } from "../entities/VCompanyLibrary.js";
import { VJobLibrary } from "../entities/VJobLibrary.js";
import { VMarkAsNotSuitLog } from "../entities/VMarkAsNotSuitLog.js";

const ViewEntities = [
  VBossLibrary,
  VChatStartupLog,
  VCompanyLibrary,
  VJobLibrary,
  VMarkAsNotSuitLog,
]

export class UpdateBossInfoTable1732032381304 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const EntityDefinition of ViewEntities) {
      const dataSource = queryRunner.connection as DataSource;
      const viewMetadata = dataSource.getMetadata(EntityDefinition);
      await queryRunner.query(`DROP VIEW IF EXISTS "${viewMetadata.tableName}"`);
    }
    if (await queryRunner.hasTable("boss_info")) {
      if (await queryRunner.hasColumn("boss_info", "encryptCompanyId")) {
        await queryRunner.changeColumn(
          "boss_info",
          "encryptCompanyId",
          new TableColumn({
            name: "encryptCompanyId",
            type: "varchar",
            isNullable: true,
          })
        );
      }
    }
    for (const EntityDefinition of ViewEntities) {
      const dataSource = queryRunner.connection as DataSource;
      const viewMetadata = dataSource.getMetadata(EntityDefinition);
        let expression = viewMetadata.expression;
      if (typeof expression === 'function') {
        expression = expression(dataSource).getQuery();
      }
      await queryRunner.query(`CREATE VIEW "${viewMetadata.tableName}" AS ${expression}`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {}
}
