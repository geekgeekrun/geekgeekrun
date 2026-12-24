import Vue from 'vue'
import ElementUI from 'element-ui'
import 'element-ui/lib/theme-chalk/index.css'
import App from './App.vue'
import router from './router.ts'
import './styles.css'

Vue.use(ElementUI)

// 宿主 iframe 通过 ?theme=dark 传入初始主题，首帧前挂到 html 上，避免加载后闪白。
if (/[?&]theme=dark(?:&|$)/.test(window.location.search || '')) {
  document.documentElement.classList.add('dark')
}

new Vue({
  router,
  render: (h) => h(App)
}).$mount('#app')
