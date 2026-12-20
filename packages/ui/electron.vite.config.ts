import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin, loadEnv } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import UnoCSS from 'unocss/vite'
import { presetUno, presetAttributify, presetIcons } from 'unocss'
import transformerDirective from '@unocss/transformer-directives'
import Replace from 'unplugin-replace/vite'

process.env = { ...process.env, ...loadEnv(process.env.NODE_ENV!, process.cwd()) }
const mainPlugins = [
  externalizeDepsPlugin({
    exclude: [
      '@geekgeekrun/utils',
      // 与 utils 同类：无构建步骤的 .mjs 源码包，须打进 bundle 而非留作 external
      // ——否则 pnpm dev 走 symlink 一切正常，问题只在 build:unpack 后暴露。
      '@geekgeekrun/protocol',
      'find-chrome-bin',
      '@geekgeekrun/launch-bosszhipin-login-page-with-preload-extension'
    ]
  }),
  // 埋点凭证构建期注入 UI 主进程入口（再由主进程通过环境变量传给 daemon/worker）
  Replace({
    delimiters: ['', ''],
    sourcemap: true,
    include: ['**/src/main/utils/gtag/index.ts'],
    values: [
      {
        find: /__GGR_GTAG_MEASUREMENT_ID__/g,
        replacement: (process.env.VITE_APP_GTAG_MEASUREMENT_ID as string) || ''
      },
      {
        find: /__GGR_GTAG_API_SECRET__/g,
        replacement: (process.env.VITE_APP_GTAG_API_SECRET as string) || ''
      }
    ]
  })
]
const preloadPlugins = [externalizeDepsPlugin()]
const rendererPlugins = [
  vue(),
  UnoCSS({
    presets: [presetUno(), presetAttributify(), presetIcons()],
    transformers: [transformerDirective()]
  })
]
if (process.env.NODE_ENV) {
  ;[mainPlugins, preloadPlugins, rendererPlugins].forEach((pluginList) => {
    pluginList.push(
      Replace({
        delimiters: ['', ''],
        sourcemap: true,
        include: ['**'],
        values: [
          {
            find: /process.env.NODE_ENV/g,
            replacement: `'${process.env.NODE_ENV}'` as string
          }
        ]
      })
    )
  })
}

/**
 * dev server 的 fs 目录缓存（Vite 5 默认开启）会记住启动时的目录快照。
 * 在 workspace 软链包（packages/*）里新增/重命名文件后，dev 仍按旧快照解析，
 * 表现为 “Failed to resolve import ... Does the file exist?” 但文件确实存在。
 * 关掉 cachedChecks，避免每次新增跨包文件都必须重启 `pnpm dev`。
 */
const devServer = { fs: { cachedChecks: false } }

export default defineConfig({
  main: {
    server: devServer,
    build: {
      rollupOptions: {
        // Playwright 栈必须外部化（不可内联）：playwright-core 含 eval/运行期文件读取，
        // 一旦被 rollup 内联进主进程 bundle，打包后无法拉起浏览器。外部化后从
        // node_modules 加载（playwright-core 另在 electron-builder asarUnpack 解包）。
        external: ['playwright', 'playwright-core', 'playwright-extra']
      },
      minify: process.env.NODE_ENV === 'development' ? undefined : 'terser',
      watch: process.env.NODE_ENV === 'development' ? {} : undefined
    },
    plugins: mainPlugins
  },
  preload: {
    server: devServer,
    plugins: preloadPlugins,
    build: {
      minify: process.env.NODE_ENV === 'development' ? undefined : 'terser',
      watch: process.env.NODE_ENV === 'development' ? {} : undefined
    }
  },
  renderer: {
    server: devServer,
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: rendererPlugins,
    build: {
      minify: process.env.NODE_ENV === 'development' ? undefined : 'terser'
    }
  }
})
