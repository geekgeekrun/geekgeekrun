<template>
  <div class="oobe-login">
    <div v-if="state.cookieValid" class="oobe-login__success">
      <div class="oobe-login__success-icon">
        <el-icon><CircleCheckFilled /></el-icon>
      </div>
      <div class="oobe-login__success-copy">
        <div class="oobe-login__success-title">已登录 BOSS 直聘</div>
        <div class="oobe-login__success-desc">
          登录凭据已安全保存在本机。下一步会继续配置求职期望。
        </div>
      </div>
      <el-button class="oobe-btn oobe-btn--ghost" :loading="pending" @click="openLogin">
        重新登录
      </el-button>
    </div>

    <template v-else>
      <div class="oobe-card oobe-login__steps-card">
        <div class="oobe-login__steps">
          <div class="oobe-login__step">
            <span class="oobe-login__step-num">1</span>
            <span>点击下方按钮，本程序会打开一个浏览器窗口</span>
          </div>
          <div class="oobe-login__step">
            <span class="oobe-login__step-num">2</span>
            <span>用短信验证码、二维码或微信小程序登录你的 BOSS 直聘账号</span>
          </div>
          <div class="oobe-login__step">
            <span class="oobe-login__step-num">3</span>
            <span>登录成功后，登录凭据会自动保存，本页面会自动继续</span>
          </div>
        </div>
        <el-button
          class="oobe-btn oobe-btn--primary oobe-login__launch"
          :loading="pending"
          @click="openLogin"
        >
          <el-icon v-if="!pending"><Link /></el-icon>
          {{ pending ? '正在等待你完成登录…' : '打开 BOSS 直聘网站' }}
        </el-button>
        <div class="oobe-login__waiting-hint">
          <template v-if="pending">
            浏览器窗口已经打开。请完成登录，成功后本页面会自动继续；也可以关闭浏览器后重新点击按钮。
          </template>
          <template v-else> 登录凭证只保存在这台电脑上，不会上传到任何第三方服务器。 </template>
        </div>
      </div>
      <div v-if="message" class="oobe-inline-error">{{ message }}</div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import { ref } from 'vue'
import { ElIcon, ElMessage } from 'element-plus'
import { CircleCheckFilled, Link } from '@element-plus/icons-vue'
import { oobeGtag } from '../analytics'
const store = useOobeStore()
const state = store.state!

const pending = ref(false)
const message = ref('')

async function openLogin(): Promise<void> {
  if (pending.value) return
  pending.value = true
  message.value = ''
  oobeGtag('oobe_login_launch_clicked', { relogin: state.cookieValid === true })
  try {
    const result = await window.api.oobe.startLogin()
    state.cookieValid = result.cookieValid === true
    oobeGtag('oobe_login_result', { ok: result.cookieValid === true })
    if (result.cookieValid) {
      ElMessage.success({ message: '登录成功，凭证已保存', grouping: true })
    } else if (result.message) {
      message.value = '登录未完成，可以再次尝试。'
    }
  } catch (err) {
    oobeGtag('oobe_login_result', { ok: false })
    message.value = err instanceof Error ? err.message : String(err)
  } finally {
    pending.value = false
  }
}
</script>
