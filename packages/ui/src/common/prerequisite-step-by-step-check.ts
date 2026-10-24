export const getAutoStartChatSteps = () => [
  {
    id: 'worker-launch',
    describe: '启动子进程'
  },
  {
    id: 'puppeteer-executable-check',
    describe: 'Puppeteer 可执行程序检查'
  },
  {
    // 浏览器真的能打开页面并渲染（读得到测试页上的标记）才算初始化成功。
    // 判据与实现见 packages/utils/browser-init-test.mjs。
    id: 'browser-init-test',
    describe: '浏览器初始化测试页面访问'
  },
  {
    id: 'basic-cookie-check',
    describe: 'Cookie 格式检查'
  },
  {
    id: 'login-status-check',
    describe: '登录状态检查'
  }
]
