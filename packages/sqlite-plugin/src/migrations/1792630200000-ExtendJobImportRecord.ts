import { MigrationInterface, QueryRunner } from 'typeorm'

export class ExtendJobImportRecord1792630200000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE job_import_record ADD COLUMN bossActiveStatus varchar')
    await runner.query('ALTER TABLE job_import_record ADD COLUMN skillTags varchar')
    await runner.query('ALTER TABLE job_import_record ADD COLUMN welfare varchar')
    await runner.query('ALTER TABLE job_import_record ADD COLUMN companyFilter varchar')
    await runner.query('ALTER TABLE job_import_record ADD COLUMN salarySource varchar')
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE job_import_record_old (
      encryptJobId varchar PRIMARY KEY NOT NULL, sourceFormat varchar NOT NULL,
      sourceCapturedAt varchar, importedAt datetime NOT NULL, fileName varchar NOT NULL,
      companyName varchar, missingDescription integer NOT NULL
    )`)
    await runner.query(`INSERT INTO job_import_record_old
      (encryptJobId, sourceFormat, sourceCapturedAt, importedAt, fileName, companyName, missingDescription)
      SELECT encryptJobId, sourceFormat, sourceCapturedAt, importedAt, fileName, companyName, missingDescription
      FROM job_import_record`)
    await runner.query('DROP TABLE job_import_record')
    await runner.query('ALTER TABLE job_import_record_old RENAME TO job_import_record')
  }
}
