import Vue from 'vue'
import VueRouter from 'vue-router'
import TermOfUse from './TermOfUse.vue'
import { AGREEMENT_ROUTE } from './agreement.ts'

Vue.use(VueRouter)

// hash 路由：安装器以 file:///...page.html#/term-of-use 打开，首启 iframe 用同一地址。
// 根路径重定向兜住「宿主直接打开 page.html」的情况。
export default new VueRouter({
  mode: 'hash',
  routes: [
    { path: '/', redirect: AGREEMENT_ROUTE },
    { path: AGREEMENT_ROUTE, component: TermOfUse }
  ]
})
