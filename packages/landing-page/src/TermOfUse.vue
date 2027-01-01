<template>
  <div class="term-of-use">
    <div class="term-of-use__inner">
      <div class="readme-title">欢迎使用GeekGeekRun！祝您求职顺利~</div>
      <div class="readme-desc">如下是使用必读，请您逐条阅读；如果已经了解且接受，请在每一条前面打勾</div>
      <el-checkbox-group v-model="checkedLabels" class="readme-article" @change="handleCheckChange">
        <el-checkbox :label="0" :class="{ unread: unread[0] }">
          本程序从某种程度上说属于辅助工具，与<el-link
            type="primary"
            :underline="false"
            @click.stop.prevent="openExternal(BOSS_AGREEMENT_URL)"
            >《BOSS直聘用户协议》</el-link
          >（2023年3月版）相关条款相违背，您在注册BOSS直聘时已签署过这一条款；根据该条款
          <i>七、用户的平台使用义务</i>、<i>八、违约责任</i>
          章节，如果一些非正常用户行为被风控监测到，您需要承受包括不仅限于<b class="color-red"
            >账号被强制退出登录、账号被限制使用、账号被封禁</b
          >等对您不利的风险；因此使用本程序即意味着<b class="color-red">您愿意接受以上风险</b
          >，且如果相关风险发生，<b class="color-red">您需要自行承担相关后果，本程序不负责</b>。
        </el-checkbox>
        <el-checkbox
          v-for="(clause, index) in clauses"
          :key="index"
          :label="index + 1"
          :class="{ unread: unread[index + 1] }"
        >
          <span v-html="clause"></span>
        </el-checkbox>
      </el-checkbox-group>
    </div>
    <transition name="el-message-fade">
      <div v-if="toastVisible" class="el-message el-message--warning" role="alert">
        <i class="el-message__icon el-icon-warning"></i>
        <p class="el-message__content">{{ toastText }}</p>
      </div>
    </transition>
  </div>
</template>

<script>
import {
  CLAUSE_COUNT,
  MESSAGE_CHECK_AGREEMENT,
  MESSAGE_AGREEMENT_RESULT,
  MESSAGE_OPEN_EXTERNAL,
  MESSAGE_THEME,
  agreementToastText,
  clearUnread,
  evaluateAgreement,
  markUnread
} from './agreement.ts'

const BOSS_AGREEMENT_URL = 'https://about.zhipin.com/agreement/'
// Kept in sync with the NSIS host (WebView2 NavigationStarting / IE BeforeNavigate2).
const EXTERNAL_SCHEME = 'ggr-open-external:'

export default {
  name: 'TermOfUse',
  data() {
    return {
      checkedLabels: [],
      unread: {},
      toastVisible: false,
      toastText: '',
      toastTimer: null,
      BOSS_AGREEMENT_URL,
      // Clauses 2..10; clause 1 is in the template because it contains the el-link.
      clauses: [
        '本程序需要存储您的登录凭据，即Cookie，来模拟您在BOSS直聘上开聊BOSS的行为；本程序仅会把您的Cookie存储在本地，并在您访问BOSS直聘时将其传输到BOSS直聘，<b class="color-red">不会泄露给第三方</b>，也不会进行除自动开聊BOSS以外的行为；<b class="color-red">请勿向他人泄漏您的Cookie</b>。',
        '本程序会通过尽可能模仿用户行为来规避相关风险，但并不能保证可以完全规避。建议您使用本程序时<b class="color-red">注意节制</b>，建议当天开聊次数用尽后，隔几天再使用。建议您<b class="color-red">注册一个本程序专用的新的BOSS直聘账号</b>进行求职。',
        '本程序原理是模拟用户在BOSS直聘网页上，寻找关键元素并进行点击操作；BOSS直聘网站经常<b>发生改版</b>，且有可能<b>包含A/B实验</b>，这将导致本程序相关脚本失效（典型表现为本程序运行到某一步骤后，<b class="color-red">浏览器重复“闪退、重新启动”</b>）。如果您在使用过程中遇上程序未按照预期执行的情况，请点击程序左下角进行反馈。',
        '您所在公司可能会采购上网行为监控工具或网关（例如奇安信、深信服、绿盟等厂商的产品），对您的计算机终端或网络进行<b class="color-red">监控</b>，从而<b class="color-red">审计、跟踪</b>您的行为；您的上级/IT/HR 可能会获取到监控数据，从而了解团队成员离职倾向。如果您不希望您的上级/IT/HR 了解到您正在求职，建议您<b class="color-red">不要在您所在公司提供的计算机终端或网络上使用本程序</b>。',
        '本程序尊重您的隐私，<b class="color-red">不会上报能够识别出您身份的信息、不会参与任何钓鱼活动、不会向您所在公司及您的上级/IT/HR报告您的求职行为、不会向猎头公司泄露您的信息</b>。但由于本程序开源，<b class="color-red">任何人均可更改本程序源码并重新发布，这一过程中其它开发者是可以加入恶意程序的，因此请从你信任的源下载本程序</b>。',
        '本程序<b class="color-red">没有内置任何付费功能</b>，<b class="color-red">下载、使用是免费的</b>，任何人可以<b class="color-red">免费获得、免费使用</b>。<b class="color-red">作者没有利用本程序赚到过任何收入</b>。如果您是从GitHub以外的地方付费后“购买”的本程序，或您被提示“必须付费后才能使用本程序”，<b class="color-red">那您大概率被骗了</b>，或者<b class="color-red">您下载到了本程序修改版</b>。<b class="color-red">本程序对此概不负责，请勿找作者商讨退款、售后事宜，相关事宜请咨询卖方</b>。',
        '本程序<b class="color-red">不对您的求职过程与结果负责</b>，为您开聊的职位均在BOSS直聘上发布，职位信息真实性由BOSS直聘负责；请<b class="color-red">自行甄别为您开聊的公司、认真决定是否参加面试、慎重选择Offer</b>。',
        '请在BOSS直聘上自行<b class="color-red">屏蔽您不期望投递的公司</b>；如果您不希望您当前公司其它具有招聘账号的员工看到您在BOSS直聘上活跃，请<b class="color-red">在BOSS直聘上屏蔽当前公司及与之关联的公司</b>。',
        '本程序经历过了多次测试，理论上来说大部分情况下可以正常运行，但可能也会出现测试用例覆盖不到位，导致程序不按预期运行的情况；如果您有顾虑，建议通过 VMware Workstation / Fusion、Oracle VirtualBox、Microsoft Hyper-V 等虚拟化技术运行本程序。如果您在使用过程中遇上程序未按照预期执行的情况，请点击程序左下角进行反馈。'
      ]
    }
  },
  mounted() {
    window.addEventListener('message', this.handleWindowMessage)
    // 安装器（WebView2 / IE）按同步返回值决定是否关闭协议窗口。
    window.checkAgreement = this.checkAgreement
    this.applyAriaLabels()
  },
  updated() {
    this.applyAriaLabels()
  },
  beforeDestroy() {
    window.removeEventListener('message', this.handleWindowMessage)
    if (window.checkAgreement === this.checkAgreement) {
      window.checkAgreement = null
    }
    if (this.toastTimer) window.clearTimeout(this.toastTimer)
  },
  methods: {
    /**
     * 契约：全部勾选返回 true；否则高亮未勾选项、提示并返回 false。
     * 安装器与首启 iframe 都只认这个返回值。
     */
    checkAgreement() {
      const checked = []
      for (let i = 0; i < CLAUSE_COUNT; i++) checked.push(this.checkedLabels.indexOf(i) >= 0)
      const result = evaluateAgreement(checked)
      if (result.ok) {
        this.unread = {}
        return true
      }
      this.unread = markUnread(result.unreadIndexes)
      this.showToast(result.unreadIndexes.length)
      this.scrollClauseIntoView(result.unreadIndexes[0])
      return false
    },
    /**
     * Element UI's $message mounts a comment node under Vite's CJS bundle of element-ui; the same
     * visual is an inline message built from Element UI's message classes, which works in IE11 too.
     */
    showToast(unreadCount) {
      this.toastText = agreementToastText(unreadCount)
      this.toastVisible = true
      if (this.toastTimer) window.clearTimeout(this.toastTimer)
      this.toastTimer = window.setTimeout(() => {
        this.toastVisible = false
        this.toastTimer = null
      }, 3000)
    },
    handleCheckChange(value) {
      for (let i = 0; i < value.length; i++) {
        if (this.unread[value[i]]) this.unread = clearUnread(this.unread, value[i])
      }
    },
    /**
     * Element UI's checkbox input does not forward aria-label; the installer's UIA tests and
     * screen readers rely on "条款 N".
     */
    applyAriaLabels() {
      this.$nextTick(() => {
        const inputs = this.$el.querySelectorAll('.el-checkbox__original')
        for (let i = 0; i < inputs.length; i++) {
          inputs[i].setAttribute('aria-label', '条款 ' + (i + 1))
        }
      })
    },
    /**
     * iframe（程序首次运行）走父窗口的 postMessage；顶层（安装器）导航到自定义 scheme，
     * 由宿主拦截并交给系统浏览器。两种方式页面都不会离开协议。
     */
    openExternal(url) {
      if (!/^https?:\/\//i.test(url)) return
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: MESSAGE_OPEN_EXTERNAL, url }, '*')
        return
      }
      window.location.href = EXTERNAL_SCHEME + encodeURI(url)
    },
    handleWindowMessage(event) {
      const data = event.data
      if (!data || typeof data !== 'object') return
      if (data.type === MESSAGE_THEME) {
        this.applyTheme(data.scheme === 'dark')
        return
      }
      if (data.type !== MESSAGE_CHECK_AGREEMENT) return
      const ok = this.checkAgreement()
      if (event.source && typeof event.source.postMessage === 'function') {
        event.source.postMessage({ type: MESSAGE_AGREEMENT_RESULT, ok: !!ok }, '*')
      }
    },
    applyTheme(dark) {
      const root = document.documentElement
      if (dark) {
        root.classList.add('dark')
      } else {
        root.classList.remove('dark')
      }
    },
    scrollClauseIntoView(index) {
      this.$nextTick(() => {
        const nodes = this.$el.querySelectorAll('.el-checkbox')
        const target = nodes[index]
        if (!target || !target.scrollIntoView) return
        try {
          target.scrollIntoView({ block: 'center', behavior: 'smooth' })
        } catch (err) {
          target.scrollIntoView(true)
        }
      })
    }
  }
}
</script>

<style lang="scss" scoped>
.term-of-use__inner {
  width: 880px;
  max-width: 100%;
  margin: 0 auto;
  padding: 30px 24px;
}
.readme-title {
  font-size: 20px;
  line-height: 1.4;
  color: #1e1e1e;
}
.readme-desc {
  margin-top: 10px;
  font-size: 14px;
  color: #606266;
}
.readme-article {
  margin-top: 10px;
}
::v-deep .el-checkbox {
  display: flex;
  align-items: flex-start;
  margin-right: 0;
  padding-left: 8px;
  border-left: 4px solid transparent;
  white-space: normal;
  &.unread {
    border-left-color: #f77a36;
    background-color: #fff5df;
  }
  .el-checkbox__input {
    margin-top: 3px;
  }
  .el-checkbox__label {
    flex: 1;
    min-width: 0;
    padding-left: 10px;
    line-height: 1.5em;
    white-space: normal;
    font-size: 14px;
    color: #303133;
  }
  & + .el-checkbox {
    margin-left: 0;
    margin-top: 5px;
  }
  &.is-checked .el-checkbox__label {
    color: #303133;
    opacity: 0.6;
  }
  .color-red {
    color: #f56c6c;
  }
  i {
    font-style: italic;
  }
  b {
    font-weight: 700;
  }
}
</style>

<style>
/* 应用内 iframe 的暗色主题：宿主通过 ?theme=dark 与 MESSAGE_THEME 切换 html.dark */
html.dark .term-of-use .readme-title {
  color: #e5eaf3;
}
html.dark .term-of-use .readme-desc {
  color: #a3a6ad;
}
html.dark .term-of-use .el-checkbox__label {
  color: #cfd3dc;
}
html.dark .term-of-use .el-checkbox.is-checked .el-checkbox__label {
  color: #cfd3dc;
  opacity: 0.6;
}
html.dark .term-of-use .el-checkbox .el-checkbox__inner {
  background-color: #141414;
  border-color: #4c4d4f;
}
html.dark .term-of-use .el-checkbox .el-checkbox__input.is-checked .el-checkbox__inner,
html.dark .term-of-use .el-checkbox .el-checkbox__input.is-indeterminate .el-checkbox__inner {
  background-color: #409eff;
  border-color: #409eff;
}
html.dark .term-of-use .el-checkbox .color-red {
  color: #f89898;
}
html.dark .term-of-use .el-checkbox.unread {
  border-left-color: #e6a23c;
  background-color: #2b2418;
}
html.dark .term-of-use .el-link.el-link--primary {
  color: #66b1ff;
}
html.dark .term-of-use .el-message {
  background-color: #2b2418;
  border-color: #3e301c;
}
html.dark .term-of-use .el-message .el-message__content {
  color: #e6a23c;
}
</style>
