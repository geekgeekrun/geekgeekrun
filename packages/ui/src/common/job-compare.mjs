export const JOB_COMPARISON_LIMIT = 4

// The same job can appear in multiple favourite folders. Use its job ID, not
// the favourite-row ID or the task that happened to discover it.
export function selectedJobIds(rows) {
  if (!Array.isArray(rows)) throw new Error('请选择需要对比的岗位')
  const ids = []
  for (const row of rows) {
    if (!row || typeof row.encryptJobId !== 'string' || !row.encryptJobId.trim())
      throw new Error('选中的岗位信息不完整，请刷新后重新选择')
    const id = row.encryptJobId.trim()
    if (!ids.includes(id)) ids.push(id)
  }
  if (ids.length < 2) throw new Error('请选择至少两个不同岗位进行对比')
  if (ids.length > JOB_COMPARISON_LIMIT) throw new Error('一次最多对比四个岗位')
  return ids
}

// Preserve the user's selection order. A missing row stays missing instead of
// substituting another record or showing a stale copy from the selection.
export function alignComparedJobs(ids, rows) {
  if (!Array.isArray(ids) || !Array.isArray(rows)) throw new Error('岗位读取结果无效')
  const allowed = new Set(ids), byId = new Map()
  if (allowed.size !== ids.length) throw new Error('选择的岗位存在重复')
  for (const row of rows) {
    const id = row?.encryptJobId
    if (typeof id !== 'string' || !allowed.has(id) || byId.has(id))
      throw new Error('岗位读取结果不一致，请刷新后重试')
    byId.set(id, row)
  }
  return ids.map(id => byId.get(id) ?? null)
}
