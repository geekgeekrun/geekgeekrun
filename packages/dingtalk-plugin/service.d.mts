export interface DingtalkTextMessage {
  dingtalkRequestBody: {
    msgtype: 'text'
    text: { content: string }
  }
  insertedTime: Date
}

/** 构造一条文本消息（与插件攒批发送时用的结构一致） */
export function createTextMessage(text: string): DingtalkTextMessage

/** 以群机器人 access token 推送一条消息体（JSON 字符串） */
export function requestDingtalkNotify(accessToken: string, body: string): Promise<Response>
