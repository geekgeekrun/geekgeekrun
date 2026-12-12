<template>
  <div class="oobe-welcome">
    <div class="oobe-welcome__hero">
      <div class="oobe-welcome__glow"></div>
      <img class="oobe-welcome__logo" :src="iconUrl" alt="牛人快跑" />
    </div>

    <div class="oobe-welcome__features">
      <div class="oobe-welcome__feature">
        <span class="oobe-welcome__num">1</span>
        <span>
          <b>准备好浏览器，登录 BOSS 直聘</b>
          <small>本程序会帮你打开浏览器，登录凭证只保存在这台电脑上。</small>
        </span>
      </div>
      <div class="oobe-welcome__feature">
        <span class="oobe-welcome__num">2</span>
        <span>
          <b>告诉程序你想找什么样的工作</b>
          <small>城市、经验、薪资、职位类型，都可以按你的偏好来。</small>
        </span>
      </div>
      <div class="oobe-welcome__feature">
        <span class="oobe-welcome__num">3</span>
        <span>
          <b>决定不合适的职位怎么处理</b>
          <small>在 BOSS 上标记、在本地跳过，还是只在本次运行中跳过。</small>
        </span>
      </div>
    </div>

    <div class="oobe-welcome__note">
      <el-icon><InfoFilled /></el-icon>
      整个向导大约需要 3-5 分钟。中途退出也没关系，下次启动会回到这里继续。
    </div>
  </div>
</template>

<script setup lang="ts">
import { ElIcon } from 'element-plus'
import { InfoFilled } from '@element-plus/icons-vue'
import iconUrl from '@renderer/../../../resources/icon.png'
</script>
