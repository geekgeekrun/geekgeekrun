/**
 * 「用当前配置模拟运行」的启动前校验。
 *
 * AI 筛选会调用真实大模型，所以启动前先确认模型配置可用，再让用户确认额度消耗。
 * 配置无效时的引导与「已读不回提醒器」一致：打开配置窗口后本次不继续，用户需要
 * 重新点击入口。
 */

import { ElMessageBox } from 'element-plus'

export type IpcInvoke = (channel: string, ...args: unknown[]) => Promise<unknown>
export type ConfirmDialog = (
  message: string,
  title: string,
  options: Record<string, unknown>
) => Promise<unknown>

const MODAL_GUARD_OPTIONS = {
  closeOnClickModal: false,
  closeOnPressEscape: false
}

/** 默认实现；测试可注入自己的 confirm 以断言分支 */
export const confirmWithElMessageBox: ConfirmDialog = (message, title, options) =>
  ElMessageBox.confirm(message, title, options as never)

export async function checkLlmConfigOrGuide({
  invoke,
  confirm = confirmWithElMessageBox,
  showError
}: {
  invoke: IpcInvoke
  confirm?: ConfirmDialog
  showError: (message: string) => void
}): Promise<boolean> {
  try {
    await invoke('check-if-llm-config-list-valid')
    return true
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (message.includes('CANNOT_FIND_VALID_CONFIG')) {
      try {
        await confirm(
          '大模型配置不存在或者包含无效配置<br />您是否希望查看并修正当前大模型配置？',
          '',
          {
            confirmButtonText: '是',
            cancelButtonText: '否',
            type: 'warning',
            dangerouslyUseHTMLString: true,
            ...MODAL_GUARD_OPTIONS
          }
        )
        await invoke('llm-config')
      } catch {
        // 用户取消，或配置窗口关闭时没有保存；两种情况都不继续本次模拟
      }
      return false
    }
    showError('大模型配置检查未通过，请重试')
    return false
  }
}

export async function confirmLlmQuota({
  confirm = confirmWithElMessageBox
}: {
  confirm?: ConfirmDialog
} = {}): Promise<boolean> {
  try {
    await confirm(
      '模拟运行会调用真实的大语言模型，消耗您的模型额度。<br />命中缓存的职位不会重复请求模型。<br /><br />是否继续运行？',
      '模拟运行',
      {
        confirmButtonText: '我已了解额度会被消耗，请继续运行',
        cancelButtonText: '取消运行',
        type: 'warning',
        dangerouslyUseHTMLString: true,
        ...MODAL_GUARD_OPTIONS
      }
    )
    return true
  } catch {
    return false
  }
}
