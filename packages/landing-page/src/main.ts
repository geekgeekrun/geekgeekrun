import Vue from 'vue'
import App from './App.vue'
import router from './router.ts'
import './styles.css'

new Vue({
  router,
  render: (h) => h(App)
}).$mount('#app')
