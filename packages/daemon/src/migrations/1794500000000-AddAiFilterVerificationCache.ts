import { MigrationInterface, QueryRunner } from 'typeorm'

export class AddAiFilterVerificationCache1794500000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "ai_filter_verification_cache" (` +
        `"id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, ` +
        `"cacheKey" varchar NOT NULL, ` +
        `"stage" varchar NOT NULL, ` +
        `"promptHash" varchar NOT NULL, ` +
        `"model" varchar NOT NULL, ` +
        `"encryptJobId" varchar, ` +
        `"jobHash" varchar NOT NULL, ` +
        `"decisionJson" text NOT NULL, ` +
        `"createdAt" datetime NOT NULL, ` +
        `"lastUsedAt" datetime NOT NULL, ` +
        `"useCount" integer NOT NULL DEFAULT 0);`
    )
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_ai_filter_verification_cache_key" ` +
        `ON "ai_filter_verification_cache" ("cacheKey");`
    )
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_filter_verification_cache_lastUsedAt" ` +
        `ON "ai_filter_verification_cache" ("lastUsedAt");`
    )
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_filter_verification_cache_stage_prompt" ` +
        `ON "ai_filter_verification_cache" ("stage", "promptHash");`
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "ai_filter_verification_cache";`)
  }
}
