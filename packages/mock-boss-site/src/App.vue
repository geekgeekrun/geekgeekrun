<template>
  <div class="app-root">
    <header class="boss-header">
      <div class="header-inner">
        <a class="logo" href="javascript:;">BOSS直聘</a>
        <nav class="main-nav">
          <a href="javascript:;">首页</a>
          <a class="active" href="javascript:;">职位</a>
          <a href="javascript:;">公司</a>
          <a href="javascript:;">校园 · 海归</a>
          <a href="javascript:;">APP</a>
          <a href="javascript:;">有了</a>
          <a href="javascript:;">海外</a>
          <a href="javascript:;">无障碍专区</a>
        </nav>
        <div class="user-nav">
          <a href="javascript:;">消息<span class="nav-chat-num">0</span></a>
          <a href="javascript:;">简历</a>
          <span class="user-name">求职者</span>
          <span class="user-avatar">求</span>
        </div>
      </div>
      <div class="header-tip">本地 Mock 页面 · 数据来自历史岗位快照，不写数据库</div>
    </header>

    <page-jobs-main />

    <footer class="mock-footer">
      <span>牛人快跑 · Mock BOSS 职位页</span>
      <span>仅用于自动化脚本本地调试</span>
    </footer>
  </div>
</template>

<script>
import PageJobsMain from './components/PageJobsMain.vue'

export default {
  name: 'App',
  components: { PageJobsMain }
}
</script>
