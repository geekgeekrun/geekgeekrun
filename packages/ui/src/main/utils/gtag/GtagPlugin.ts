import gtag from '.'
import { RECRUIT_PLATFORMS } from '@geekgeekrun/utils/analytics/recruit-platform.mjs'

export default class GtagPlugin {
  apply(hooks) {
    hooks.newChatStartup.tap('GtagPlugin', (jobData, { chatStartupFrom, jobSource }) => {
      gtag('new_chat_startup', {
        chatStartupFrom,
        encryptJobId: jobData.jobInfo.encryptId,
        jobSource,
        recruitPlatform: RECRUIT_PLATFORMS.BOSS
      })
    })
    hooks.jobMarkedAsNotSuit.tap(
      'GtagPlugin',
      (jobData, { markFrom, markOp, markReason, jobSource }) => {
        gtag('job_marked_as_not_suit', {
          markFrom,
          markOp,
          markReason,
          bossActiveTimeDesc: jobData.bossInfo.activeTimeDesc,
          encryptJobId: jobData.jobInfo.encryptId,
          jobSource,
          recruitPlatform: RECRUIT_PLATFORMS.BOSS
        })
      }
    )
    hooks.noPositionFoundForCurrentJob.tap('GtagPlugin', () => {
      gtag('no_position_found_for_current_job')
    })
    hooks.noPositionFoundAfterTraverseAllJob.tap('GtagPlugin', () => {
      gtag('no_position_found_after_traverse_all_job')
    })
    hooks.encounterEmptyRecommendJobList.tap('GtagPlugin', ({ pageQuery }) => {
      gtag('encounter_empty_rec_job_list', { pageQuery })
    })
    hooks.sageTimeEnter.tap('GtagPlugin', ({ tag, totalEnabledTimes, recordedOpCount }) => {
      gtag('sage_time_enter', { tag, totalEnabledTimes, recordedOpCount })
    })
    hooks.sageTimeExit.tap('GtagPlugin', ({ tag, totalEnabledTimes, recordedOpCount }) => {
      gtag('sage_time_exit', { tag, totalEnabledTimes, recordedOpCount })
    })
  }
}
