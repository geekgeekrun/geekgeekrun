/**
 * 守护进程独占的数据库初始化。
 *
 * 从 `@geekgeekrun/sqlite-plugin` 迁入（P9 sqlite-plugin 端点化）。
 * entity 与 migration 类现已迁入 `./entities/` 与 `./migrations/`。
 */
import 'reflect-metadata'
import * as typeorm from 'typeorm'
import { AiMatchRecord } from '../entities/AiMatchRecord.js'
import { AiFilterVerificationCache } from '../entities/AiFilterVerificationCache.js'
import { BossActiveStatusRecord } from '../entities/BossActiveStatusRecord.js'
import { BossInfo } from '../entities/BossInfo.js'
import { BossInfoChangeLog } from '../entities/BossInfoChangeLog.js'
import { ChatMessageRecord } from '../entities/ChatMessageRecord.js'
import { ChatStartupLog } from '../entities/ChatStartupLog.js'
import { CompanyInfo } from '../entities/CompanyInfo.js'
import { CompanyInfoChangeLog } from '../entities/CompanyInfoChangeLog.js'
import { JobHireStatusRecord } from '../entities/JobHireStatusRecord.js'
import { FilterConditionSnapshot } from '../entities/FilterConditionSnapshot.js'
import { FilterFavorite } from '../entities/FilterFavorite.js'
import { FilterHistory } from '../entities/FilterHistory.js'
import { JobInfo } from '../entities/JobInfo.js'
import { JobInfoChangeLog } from '../entities/JobInfoChangeLog.js'
import { LlmModel } from '../entities/LlmModel.js'
import { LlmModelUsageRecord } from '../entities/LlmModelUsageRecord.js'
import { VLlmModelUsageRecord } from '../entities/VLlmModelUsageRecord.js'
import { MarkAsNotSuitLog } from '../entities/MarkAsNotSuitLog.js'
import { UserInfo } from '../entities/UserInfo.js'
import { AutoStartChatRunRecord } from '../entities/AutoStartChatRunRecord.js'
import { VBossLibrary } from '../entities/VBossLibrary.js'
import { VChatStartupLog } from '../entities/VChatStartupLog.js'
import { VCompanyLibrary } from '../entities/VCompanyLibrary.js'
import { VJobLibrary } from '../entities/VJobLibrary.js'
import { VMarkAsNotSuitLog } from '../entities/VMarkAsNotSuitLog.js'

import { Init1000000000000 } from '../migrations/1000000000000-Init.js'
import { UpdateChatStartupLogTable1729182577167 } from '../migrations/1729182577167-UpdateChatStartupLogTable.js'
import { UpdateBossInfoTable1732032381304 } from '../migrations/1732032381304-UpdateBossInfoTable.js'
import { AddColumnForMarkAsNotSuitLog1746092370665 } from '../migrations/1746092370665-AddColumnForMarkAsNotSuitLog.js'
import { AddJobSourceColumnForChatStartupLogAndMarkAsNotSuitLog1752380078526 } from '../migrations/1752380078526-AddJobSourceColumnForChatStartupLogAndMarkAsNotSuitLog.js'
import { AddJobHireStatusTable1766466476822 } from '../migrations/1766466476822-AddJobHireStatusTable.js'
import { AddNotSuitReasonsAndFilterConditionSnapshot1792870000000 } from '../migrations/1792870000000-AddNotSuitReasonsAndFilterConditionSnapshot.js'
import { AddFilterLibraryTables1792870000001 } from '../migrations/1792870000001-AddFilterLibraryTables.js'
import { AddAiMatchRecordAndMatchMethod1793000000000 } from '../migrations/1793000000000-AddAiMatchRecordAndMatchMethod.js'
import { AddAiMatchInsightToMarkRecordView1794100000000 } from '../migrations/1794100000000-AddAiMatchInsightToMarkRecordView.js'
import { AddAiMatchInsightToChatRecordView1794200000000 } from '../migrations/1794200000000-AddAiMatchInsightToChatRecordView.js'
import { AddFilterConditionToChatRecord1794300000000 } from '../migrations/1794300000000-AddFilterConditionToChatRecord.js'
import { AddSalaryTypeToJobInfo1794400000000 } from '../migrations/1794400000000-AddSalaryTypeToJobInfo.js'
import { AddAiFilterVerificationCache1794500000000 } from '../migrations/1794500000000-AddAiFilterVerificationCache.js'
import { AddLlmModelTableAndHash1794600000000 } from '../migrations/1794600000000-AddLlmModelTableAndHash.js'

export function initDb(dbFilePath: string) {
  const { DataSource } = typeorm
  const appDataSource = new DataSource({
    type: 'better-sqlite3',
    synchronize: false,
    logging: true,
    logger: 'simple-console',
    database: dbFilePath,
    entities: [
      ChatStartupLog,
      AiMatchRecord,
      BossInfo,
      BossInfoChangeLog,
      CompanyInfo,
      CompanyInfoChangeLog,
      JobInfo,
      JobInfoChangeLog,
      BossActiveStatusRecord,
      UserInfo,
      AutoStartChatRunRecord,
      VChatStartupLog,
      VBossLibrary,
      VJobLibrary,
      VCompanyLibrary,
      MarkAsNotSuitLog,
      VMarkAsNotSuitLog,
      ChatMessageRecord,
      LlmModel,
      LlmModelUsageRecord,
      VLlmModelUsageRecord,
      JobHireStatusRecord,
      FilterConditionSnapshot,
      FilterHistory,
      FilterFavorite,
      AiFilterVerificationCache
    ],
    migrations: [
      Init1000000000000,
      UpdateChatStartupLogTable1729182577167,
      UpdateBossInfoTable1732032381304,
      AddColumnForMarkAsNotSuitLog1746092370665,
      AddJobSourceColumnForChatStartupLogAndMarkAsNotSuitLog1752380078526,
      AddJobHireStatusTable1766466476822,
      AddNotSuitReasonsAndFilterConditionSnapshot1792870000000,
      AddFilterLibraryTables1792870000001,
      AddAiMatchRecordAndMatchMethod1793000000000,
      AddAiMatchInsightToMarkRecordView1794100000000,
      AddAiMatchInsightToChatRecordView1794200000000,
      AddFilterConditionToChatRecord1794300000000,
      AddSalaryTypeToJobInfo1794400000000,
      AddAiFilterVerificationCache1794500000000,
      AddLlmModelTableAndHash1794600000000
    ],
    migrationsRun: true
  })
  return appDataSource.initialize()
}
