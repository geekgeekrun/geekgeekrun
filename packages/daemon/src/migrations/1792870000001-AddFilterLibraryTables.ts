import { MigrationInterface, QueryRunner } from 'typeorm'

export class AddFilterLibraryTables1792870000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['filter_history', 'filter_favorite']) {
      await queryRunner.query(
        `CREATE TABLE IF NOT EXISTS "${table}" (` +
          `"id" varchar PRIMARY KEY NOT NULL, ` +
          `"kind" varchar NOT NULL, ` +
          `"content" text NOT NULL, ` +
          `"createdAt" datetime NOT NULL, ` +
          `"updatedAt" datetime NOT NULL, ` +
          `"lastUsedAt" datetime NOT NULL);`
      )
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "idx_${table}_kind_lastUsedAt" ON "${table}" ("kind", "lastUsedAt");`
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "filter_favorite";`)
    await queryRunner.query(`DROP TABLE IF EXISTS "filter_history";`)
  }
}
