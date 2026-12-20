import { readConfigFile } from './runtime-file-utils.mjs'
import { sleep } from "@geekgeekrun/utils/sleep.mjs"
let {
  isSageTimeEnabled,
  sageTimeOpTimes,
  sageTimePauseMinute,
} = readConfigFile('boss.json')
isSageTimeEnabled = isSageTimeEnabled ?? true
sageTimeOpTimes =
  isNaN(parseInt(sageTimeOpTimes)) ||
  parseInt(sageTimeOpTimes) < 1
    ? 100
    : parseInt(sageTimeOpTimes)
sageTimePauseMinute =
  isNaN(parseFloat(sageTimePauseMinute)) ||
  parseFloat(sageTimePauseMinute) < 0
    ? 15
    : parseFloat(sageTimePauseMinute)
if (parseFloat(sageTimePauseMinute) === 0) {
  isSageTimeEnabled = false
}

/**
 * 摸鱼等待期间多久问一次「用户是否点了立即结束」。
 *
 * 走本地守护进程 HTTP，1 秒一次足够跟手；间隔再长，点击后的反应会明显迟滞。
 */
const SAGE_TIME_SKIP_POLL_INTERVAL_MS = 1000

let totalEnabledTimes = 0
let recordedOpCount = 0
/**
 * 重启后待续上的摸鱼：上一次进入摸鱼的结束时间（绝对毫秒）。
 *
 * worker 启动时从 daemon 的内存快照恢复；下一个计数点会先等完剩余部分再继续，
 * 而不是重开一整段暂停、也不是直接跳过。
 */
let pendingSageTimeEndAt = null

/** 配置快照：界面据此决定显不显示摸鱼模式进度 */
export const getSageTimeConfig = () => ({
  enabled: isSageTimeEnabled,
  opTimes: sageTimeOpTimes,
  pauseMinute: sageTimePauseMinute,
})

/** 当前运行态快照（界面与守护进程的运行态都用这个形状） */
export const getSageTimeState = (extra = {}) => ({
  ...getSageTimeConfig(),
  recordedOpCount,
  totalEnabledTimes,
  ...extra,
})

/**
 * 睡满 ms；期间若 `isSkipRequested()` 返回 true 则提前结束。
 *
 * 没有注入探测函数时退回一次 sleep——单测与不关心界面的调用方保持原行为。
 * 循环用剩余时长递减而不是 `Date.now()` 判定，单测里注入的瞬时 sleep 也能正常收敛。
 */
const sleepUntilSageTimeEnds = async (ms, { isSkipRequested, tag, totalEnabledTimes: times }) => {
  if (typeof isSkipRequested !== 'function') {
    await sleep(ms)
    return { skipped: false }
  }
  let remainingMs = ms
  while (remainingMs > 0) {
    const chunk = Math.min(SAGE_TIME_SKIP_POLL_INTERVAL_MS, remainingMs)
    // 先睡再问：进入摸鱼的状态消息需要先到达守护进程，把上一轮遗留的
    // 「立即结束」请求清掉（界面也正是收到它之后才显示按钮）。
    await sleep(chunk)
    remainingMs -= chunk
    let skipped = false
    try {
      skipped = Boolean(await isSkipRequested({ tag, totalEnabledTimes: times }))
    } catch (err) {
      console.error('[SageTime] 查询「立即结束」状态失败，继续等待', err)
    }
    if (skipped) {
      return { skipped: true }
    }
  }
  return { skipped: false }
}

/**
 * 用 daemon 保存的上一次运行态恢复计数与摸鱼倒计时。
 *
 * 只在 worker 启动时调用一次。返回需要宣告给守护进程/界面的状态；
 * 没有可恢复内容（未启用、没有快照、快照不可用）时返回 null。
 *
 * 快照里的摸鱼若在停机期间已经结束，按「已完成」处理：计数归零，
 * `totalEnabledTimes` 保留（它统计的是本进程/本轮累计进入次数）。
 */
export const restoreSageTimeState = (state) => {
  if (!isSageTimeEnabled) {
    return null
  }
  if (!state || typeof state !== 'object') {
    return null
  }
  const count = Number(state.recordedOpCount)
  if (Number.isInteger(count) && count >= 0) {
    recordedOpCount = count
  }
  const times = Number(state.totalEnabledTimes)
  if (Number.isInteger(times) && times >= 0) {
    totalEnabledTimes = times
  }

  if (state.phase === 'saging') {
    const endAt = Number(state.sageTimeEndAt)
    if (Number.isFinite(endAt) && endAt > Date.now()) {
      pendingSageTimeEndAt = endAt
      const restoredPauseMs = Number(state.pauseMs)
      return {
        phase: 'saging',
        sageTimeEndAt: endAt,
        ...(Number.isFinite(restoredPauseMs) && restoredPauseMs > 0
          ? { pauseMs: restoredPauseMs }
          : {}),
      }
    }
    // 停机期间摸鱼已经走完
    recordedOpCount = 0
  }

  pendingSageTimeEndAt = null
  return { phase: 'counting', sageTimeEndAt: null }
}

export const waitForSageTimeOrJustContinue = async ({
  tag,
  hooks,
} = {}) => {
  if (!isSageTimeEnabled) {
    return
  }
  const tagText = tag ? ` ${tag}` : ''

  // 重启后恢复的摸鱼：先等完原来的剩余时间（期间同样支持「立即结束」），
  // 再按一次正常的摸鱼收尾处理。
  if (pendingSageTimeEndAt) {
    const endAt = pendingSageTimeEndAt
    pendingSageTimeEndAt = null
    const remainingMs = Math.max(0, endAt - Date.now())
    if (remainingMs > 0) {
      console.log(
        `[SageTime${tagText}] 重启后继续摸鱼；剩余 ${Math.ceil(remainingMs / 1000)} 秒；第 ${totalEnabledTimes} 次`
      )
      const skipCheck = hooks?.sageTimeSkipCheck
      const { skipped } = await sleepUntilSageTimeEnds(remainingMs, {
        isSkipRequested: skipCheck ? (args) => skipCheck.promise(args) : undefined,
        tag,
        totalEnabledTimes,
      })
      await hooks?.sageTimeExit?.promise(
        getSageTimeState({
          tag,
          phase: 'counting',
          pauseMs: remainingMs,
          skipped,
          sageTimeEndAt: null,
        })
      )
    }
    recordedOpCount = 0
    await hooks?.sageTimeProgress?.promise?.(
      getSageTimeState({ phase: 'counting', sageTimeEndAt: null })
    )
    return
  }

  const pauseMs = sageTimePauseMinute * 60 * 1000
  if (recordedOpCount > sageTimeOpTimes) {
    totalEnabledTimes++
    const sageTimeEndAt = Date.now() + pauseMs
    console.log(`[SageTime${tagText}] 请求已达限制，开启；当前记录次数 ${recordedOpCount}；第 ${totalEnabledTimes} 次开启`)
    await hooks?.sageTimeEnter?.promise(
      getSageTimeState({
        tag,
        phase: 'saging',
        pauseMs,
        sageTimeEndAt,
      })
    )
    const skipCheck = hooks?.sageTimeSkipCheck
    const { skipped } = await sleepUntilSageTimeEnds(pauseMs, {
      isSkipRequested: skipCheck ? (args) => skipCheck.promise(args) : undefined,
      tag,
      totalEnabledTimes,
    })
    console.log(
      skipped
        ? `[SageTime${tagText}] 用户点击立即结束，关闭；当前记录次数 ${recordedOpCount}；第 ${totalEnabledTimes} 次关闭`
        : `[SageTime${tagText}] 请求限制已解除，关闭；当前记录次数 ${recordedOpCount}；第 ${totalEnabledTimes} 次关闭`
    )
    await hooks?.sageTimeExit?.promise(
      getSageTimeState({
        tag,
        phase: 'counting',
        pauseMs,
        skipped,
        sageTimeEndAt: null,
      })
    )
    recordedOpCount = 0
  }
  else {
    console.log(`[SageTime${tagText}] 请求未达限制；当前记录次数 ${recordedOpCount}；已开启过 ${totalEnabledTimes} 次`)
    recordedOpCount++
  }
  await hooks?.sageTimeProgress?.promise?.(
    getSageTimeState({
      phase: 'counting',
      sageTimeEndAt: null,
    })
  )
}