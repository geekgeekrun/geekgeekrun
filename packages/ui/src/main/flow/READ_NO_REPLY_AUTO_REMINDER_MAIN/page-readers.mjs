/**
 * 页面内 `__vue__` 读取器。
 *
 * 这些函数会被直接传给 `page.evaluate()`，所以必须**自包含**：不引用任何模块级
 * 变量/导入。它们只返回 JSON 可序列化的显式字段，避免把 Vue 实例、响应式对象、
 * 函数或循环引用带过进程边界。
 *
 * 用 .mjs 是因为 e2e 的 Playwright runner 会把测试文件转成 CJS；导入 ui 包里没有
 * "type": "module" 的 .ts 会直接 SyntaxError。纯 JS 文件两边都能加载。
 */

export function readUserInfoFromPage() {
  const userInfo = document.querySelector('.main-wrap')?.__vue__?.$store?.state?.userInfo
  if (!userInfo) return null
  return {
    encryptUserId: userInfo.encryptUserId,
    name: userInfo.name
  }
}

export function readBossInfoFromPage() {
  const boss = document.querySelector('.chat-conversation .chat-record')?.__vue__?.boss
  if (!boss) return null
  return {
    encryptBossId: boss.encryptBossId,
    name: boss.name,
    title: boss.title
  }
}

export function readChatListFromPage() {
  const list = document.querySelector('.main-wrap .chat-user')?.__vue__?.list
  if (!Array.isArray(list)) return []
  return list.map((item) => ({
    encryptJobId: item?.encryptJobId,
    brandName: item?.brandName,
    updateTime: item?.updateTime,
    lastIsSelf: item?.lastIsSelf,
    lastMsgStatus: item?.lastMsgStatus,
    lastText: item?.lastText,
    unreadCount: item?.unreadCount
  }))
}

export function readHistoryMessagesFromPage() {
  const vue = document.querySelector('.message-content .chat-record')?.__vue__
  const list = vue?.list$ ?? vue?.records$ ?? []
  if (!Array.isArray(list)) return []
  return list.map((item) => ({
    mid: item?.mid,
    style: item?.style,
    type: item?.type,
    time: item?.time,
    text: item?.text,
    status: item?.status,
    templateId: item?.templateId,
    messageType: item?.messageType,
    bizType: item?.bizType,
    isSelf: item?.isSelf,
    extend: item?.extend
      ? { greetingQuestionAnswer: item.extend.greetingQuestionAnswer }
      : undefined,
    dialog: item?.dialog ? { type: item.dialog.type } : undefined,
    image: item?.image
      ? { originImage: { url: item.image.originImage?.url } }
      : undefined
  }))
}

export function readConversationFromPage() {
  const conversation = document.querySelector(
    '.chat-conversation .chat-im.chat-editor'
  )?.__vue__?.conversation$
  if (!conversation) return null
  return {
    encryptJobId: conversation.encryptJobId,
    bothTalked: conversation.bothTalked
  }
}

export function readSelectedFriendFromPage() {
  const friend = document.querySelector('.chat-conversation')?.__vue__?.selectedFriend$
  if (!friend) return null
  return { positionName: friend.positionName }
}
