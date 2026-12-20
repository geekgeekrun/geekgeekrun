export {}

declare global {
  interface Window {
    /** 安装器在点击「同意」时同步调用；组件卸载后为 null。 */
    checkAgreement: (() => boolean) | null
  }
}
