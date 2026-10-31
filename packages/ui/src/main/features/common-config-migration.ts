/**
 * 主配置页保存时完成共享配置退役迁移。
 *
 * 只有主配置页会带这个标记；催单页也走同一个保存 IPC，但它不提交筛选字段，
 * 若在这里无条件删开关，会把尚未合并的共享值丢掉。
 */
export function completeCommonConfigMigration(
  bossConfig: Record<string, unknown>,
  payload: Record<string, unknown>
): boolean {
  if (payload?.__completeCommonConfigMigration !== true) return false
  if (!Object.hasOwn(bossConfig, 'fieldsForUseCommonConfig')) return false
  delete bossConfig.fieldsForUseCommonConfig
  return true
}
