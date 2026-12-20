import type {
  ReminderBossInfo,
  ReminderChatListItem,
  ReminderConversation,
  ReminderHistoryMessage,
  ReminderSelectedFriend,
  ReminderUserInfo
} from './types'

export function readUserInfoFromPage(): ReminderUserInfo | null
export function readBossInfoFromPage(): ReminderBossInfo | null
export function readChatListFromPage(): ReminderChatListItem[]
export function readHistoryMessagesFromPage(): ReminderHistoryMessage[]
export function readConversationFromPage(): ReminderConversation | null
export function readSelectedFriendFromPage(): ReminderSelectedFriend | null
