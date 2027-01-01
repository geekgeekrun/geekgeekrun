/**
 * 首帧主题初始化（阻塞式经典脚本）。
 *
 * 必须在首帧绘制前同步给 html 加 dark 类，避免暗色模式启动时先闪几帧白屏。
 * 本文件由 index.html 在 <head> 中直接引入，不经过 Vite 打包；解析规则需与
 * src/renderer/src/hooks/useColorScheme.ts 保持一致。
 */
;(function () {
  try {
    var STORAGE_KEY = 'geekgeekrun-color-scheme'
    var stored = window.localStorage.getItem(STORAGE_KEY)
    var scheme = stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
    var systemDark =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    var dark = scheme === 'dark' || (scheme === 'system' && systemDark)
    var root = document.documentElement
    root.classList.toggle('dark', dark)
    root.style.colorScheme = dark ? 'dark' : 'light'
  } catch (_) {
    // 读取失败时保持默认（跟随系统由后续 useColorScheme 兜底），不阻塞页面加载
  }
})()
