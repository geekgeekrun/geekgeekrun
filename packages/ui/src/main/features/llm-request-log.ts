import { saveGptCompletionRequestRecord } from '@geekgeekrun/sqlite-plugin/dist/handlers'

export enum RequestSceneEnum {
  testing = 1,
  readNoReplyAutoReminder = 2,
  geekAutoStartChatWithBoss = 3
}

export const recordGptCompletionRequest = async (payload) => {
  const o = { ...payload }
  await saveGptCompletionRequestRecord(null, [o])
}
