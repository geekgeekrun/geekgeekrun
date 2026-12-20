/**
 * web（renderer）测试环境的公共 setup。
 * 供 happy-dom 环境下的 Vue 组件 / Pinia store 测试使用。
 */
import { config } from '@vue/test-utils'

// Element Plus 的部分组件依赖 teleport / 全局注册，测试中按需 stub。
// 默认对 el-message 之类的命令式 API 由各用例自行 mock。
config.global.stubs = {
  ...config.global.stubs,
  transition: false,
  'transition-group': false
}
