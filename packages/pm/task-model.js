/**
 * Task / Owner 模型 —— 把此前隐式的记账变成有名字、有不变式的东西。
 *
 * 两个此前被同一个 `workerId` 一身二任的身份，在这里分开：
 *
 *  - **singletonKey**（即原来的 `workerId`，如 `geekAutoStartWithBossMain`）
 *    回答「这是哪一类任务」，用于启动时的幂等去重，也是对外线协议里的标识。
 *  - **taskId**（uuid）回答「这是哪一次运行」，用于停止意图与事件归因。
 *
 * 混作一谈的代价是具体的：用户「停止」之后立刻「再运行」，停止意图（按 key 记）
 * 还挂着，新的一次启动会被当成竞态而取消——点了运行却什么都没发生。
 *
 * 归属（owner）三选一，不变式是「owner 消失 ⇒ 其名下 task 全部停止」：
 *  - `session:<id>`   某条会话名下，会话断开即回收
 *  - `schedule:<id>`  定时任务拉起
 *  - `detached`       显式常驻，不随任何会话消亡
 */
const { randomUUID } = require('node:crypto')

const OWNER_DETACHED = 'detached'
const OWNER_KIND = Object.freeze({
  SESSION: 'session',
  SCHEDULE: 'schedule',
  DETACHED: 'detached'
})

/** 每次启动唯一。 */
function createTaskId() {
  return randomUUID()
}

function sessionOwner(sessionId) {
  if (!sessionId) {
    throw new TypeError('sessionOwner 需要一个非空的 sessionId')
  }
  return `${OWNER_KIND.SESSION}:${sessionId}`
}

function scheduleOwner(scheduleId) {
  if (!scheduleId) {
    throw new TypeError('scheduleOwner 需要一个非空的 scheduleId')
  }
  return `${OWNER_KIND.SCHEDULE}:${scheduleId}`
}

/**
 * 解析 owner 字符串。无法识别的一律按 `detached` 处理——宁可让任务多活着，
 * 也不要因为一个拼错的 owner 把它连坐杀掉。
 */
function parseOwner(owner) {
  if (typeof owner !== 'string' || owner === '' || owner === OWNER_DETACHED) {
    return { kind: OWNER_KIND.DETACHED, id: null }
  }
  const separatorIndex = owner.indexOf(':')
  if (separatorIndex <= 0) {
    return { kind: OWNER_KIND.DETACHED, id: null }
  }
  const kind = owner.slice(0, separatorIndex)
  const id = owner.slice(separatorIndex + 1)
  if ((kind !== OWNER_KIND.SESSION && kind !== OWNER_KIND.SCHEDULE) || id === '') {
    return { kind: OWNER_KIND.DETACHED, id: null }
  }
  return { kind, id }
}

function isDetached(owner) {
  return parseOwner(owner).kind === OWNER_KIND.DETACHED
}

/**
 * 归属登记表：owner -> 它名下的 taskId 集合，以及 taskId -> owner 的反查。
 *
 * 取代此前的 `socketToWorkerIdSetMap`（socket -> workerId 集合）。差别有三：
 * owner 有了名字而不只是一个 socket 引用；`detached` 有了表达方式；
 * 归属的是**这一次运行**（taskId）而不是**这一类任务**（key）。
 */
class OwnershipRegistry {
  #taskIdsByOwner = new Map()
  #ownerByTaskId = new Map()

  /** 登记归属。`detached` 不记账——它本来就不受任何 owner 消亡影响。 */
  assign(taskId, owner) {
    if (!taskId) {
      throw new TypeError('assign 需要一个非空的 taskId')
    }
    if (isDetached(owner)) {
      this.#ownerByTaskId.set(taskId, OWNER_DETACHED)
      return
    }
    this.#ownerByTaskId.set(taskId, owner)
    let set = this.#taskIdsByOwner.get(owner)
    if (!set) {
      set = new Set()
      this.#taskIdsByOwner.set(owner, set)
    }
    set.add(taskId)
  }

  /** 任务结束时摘除登记。 */
  release(taskId) {
    const owner = this.#ownerByTaskId.get(taskId)
    this.#ownerByTaskId.delete(taskId)
    if (!owner || owner === OWNER_DETACHED) {
      return
    }
    const set = this.#taskIdsByOwner.get(owner)
    if (!set) {
      return
    }
    set.delete(taskId)
    if (set.size === 0) {
      this.#taskIdsByOwner.delete(owner)
    }
  }

  ownerOf(taskId) {
    return this.#ownerByTaskId.get(taskId) ?? null
  }

  /** owner 名下的 taskId 列表。`detached` 恒为空——它不属于任何 owner。 */
  tasksOwnedBy(owner) {
    if (isDetached(owner)) {
      return []
    }
    return [...(this.#taskIdsByOwner.get(owner) ?? [])]
  }

  /** owner 消失：取出其名下全部 taskId 并清空登记，交由调用方逐个停止。 */
  takeAllOwnedBy(owner) {
    const taskIds = this.tasksOwnedBy(owner)
    for (const taskId of taskIds) {
      this.release(taskId)
    }
    return taskIds
  }

  get size() {
    return this.#ownerByTaskId.size
  }
}

module.exports = {
  OWNER_DETACHED,
  OWNER_KIND,
  createTaskId,
  sessionOwner,
  scheduleOwner,
  parseOwner,
  isDetached,
  OwnershipRegistry
}
