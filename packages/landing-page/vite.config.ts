import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue2'
import legacy from '@vitejs/plugin-legacy'

// 产物是 page.html + 相对 assets/：
//  - NSIS 把这些文件整体解压到 $PLUGINSDIR\agreement\ 后以 file:// 打开；
//  - 应用首启 iframe 也从 renderer/public/landing-page/ 整体加载。
// 采用相对 base，让 file:// 与 http:// 下的资源路径都成立。
// IE11 由 @vitejs/plugin-legacy 生成 nomodule 分支 + core-js polyfill 兜住。
export default defineConfig({
  base: './',
  plugins: [
    vue(),
    legacy({
      targets: ['ie >= 11'],
      renderLegacyChunks: true
    })
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
    rollupOptions: {
      input: fileURLToPath(new URL('./page.html', import.meta.url))
    }
  }
})
