enum GoldGeekStatus {
  WITHOUT = 0,
  WITH = 1
}
export enum MsgStatus {
  BOSS_MESSAGE_OR_SYSTEM_MESSAGE = 0,
  HAS_NOT_READ = 1,
  HAS_READ = 2,
  HAS_REVOKE = 3
}
enum TipType {
  EMPTY = 0
}

/** 从页面 `__vue__` 取出的普通对象——跨 page.evaluate 只传这些字段。 */
export interface ReminderUserInfo {
  encryptUserId?: string
  name?: string
}

export interface ReminderBossInfo {
  encryptBossId?: string
  name?: string
  title?: string
}

export type ReminderChatListItem = Pick<
  ChatListItem,
  | 'encryptJobId'
  | 'brandName'
  | 'updateTime'
  | 'lastIsSelf'
  | 'lastMsgStatus'
  | 'lastText'
  | 'unreadCount'
>

export interface ReminderHistoryMessage {
  mid?: string
  style?: string
  type?: string
  time?: number
  text?: string
  status?: number
  templateId?: number
  messageType?: string
  bizType?: number
  isSelf?: boolean
  extend?: { greetingQuestionAnswer?: unknown }
  dialog?: { type?: number }
  image?: { originImage?: { url?: any } }
}

export interface ReminderConversation {
  encryptJobId?: string
  bothTalked?: boolean
}

export interface ReminderSelectedFriend {
  positionName?: string
}

export interface ChatListItem {
  name: string
  avatar: string
  encryptBossId: string
  securityId: string
  encryptJobId: string
  brandName: string
  friendSource: number
  friendId: number
  uniqueId: `${ChatListItem['friendId']}-${number}`
  isTop: number // enum
  isFiltered: boolean
  relationType: number
  sourceTitle: string
  goldGeekStatus: GoldGeekStatus // enum
  lastText: string
  lastMessageId: string
  unreadCount: number
  lastMsgStatus: MsgStatus
  lastTS: number
  updateTime: number
  filterReasonList: null | unknown
  title: string
  tipType: TipType
  lastIsSelf: boolean
}
