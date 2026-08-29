import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// 运行时目录隔离：worker 启动即注入，早于任何测试模块加载（含 runtime-file-utils
// 的模块级副作用）。setupFiles(home-isolation) 再兜底一次。
const TEST_HOME = path.join(os.tmpdir(), 'ggr-vitest-home')
fs.mkdirSync(TEST_HOME, { recursive: true })

const COMMON_EXCLUDE = ['**/node_modules/**', '**/dist/**', '**/out/**']

export default defineConfig({
  test: {
    env: {
      USERPROFILE: TEST_HOME,
      HOME: TEST_HOME
    },
    // Vitest 4：以 projects 取代已弃用的 vitest.workspace.ts
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          setupFiles: ['./test/setup/home-isolation.ts'],
          include: [
            'packages/daemon/src/**/*.{test,spec}.{ts,mjs,js}',
            'packages/protocol/**/*.{test,spec}.{ts,mjs,js}',
            'packages/utils/**/*.{test,spec}.{ts,mjs,js}',
            'packages/sqlite-plugin/**/*.{test,spec}.{ts,mjs,js}',
            'packages/pm/**/*.{test,spec}.{ts,mjs,js}',
            'packages/dingtalk-plugin/**/*.{test,spec}.{ts,mjs,js}',
            'packages/laodeng/**/*.{test,spec}.{ts,mjs,js}',
            'packages/geek-auto-start-chat-with-boss/**/*.{test,spec}.{ts,mjs,js}',
            'packages/launch-bosszhipin-login-page-with-preload-extension/**/*.{test,spec}.{ts,mjs,js}',
            'packages/run-core-of-geek-auto-start-chat-with-boss/**/*.{test,spec}.{ts,mjs,js}',
            'packages/ui/src/main/**/*.{test,spec}.{ts,mjs,js}',
            'packages/ui/src/preload/**/*.{test,spec}.{ts,mjs,js}',
            'packages/ui/src/common/**/*.{test,spec}.{ts,mjs,js}'
          ],
          exclude: COMMON_EXCLUDE
        }
      },
      {
        plugins: [vue()],
        resolve: {
          alias: {
            '@renderer': path.resolve(import.meta.dirname, 'packages/ui/src/renderer/src')
          }
        },
        test: {
          name: 'web',
          environment: 'happy-dom',
          setupFiles: ['./test/setup/home-isolation.ts', './test/setup/vue.ts'],
          include: ['packages/ui/src/renderer/**/*.{test,spec}.{ts,mjs,js}'],
          exclude: COMMON_EXCLUDE
        }
      }
    ],
    coverage: {
      provider: 'v8',
      all: true,
      reporter: ['text', 'text-summary', 'html'],
      // 门槛只针对下方 include 且未被 exclude 的范围
      thresholds: {
        lines: 80
      },
      include: [
        'packages/daemon/src/**/*.ts',
        'packages/protocol/**/*.{mjs,js,ts}',
        'packages/utils/**/*.{mjs,js,ts}',
        'packages/sqlite-plugin/src/**/*.ts',
        'packages/dingtalk-plugin/**/*.mjs',
        'packages/laodeng/**/*.js',
        'packages/geek-auto-start-chat-with-boss/**/*.mjs',
        'packages/launch-bosszhipin-login-page-with-preload-extension/**/*.mjs',
        'packages/run-core-of-geek-auto-start-chat-with-boss/**/*.mjs',
        'packages/ui/src/**/*.{ts,vue,js}'
      ],
      exclude: [
        // —— 完全依赖 BOSS 直聘、无法脱站测试的主脚本（提案明确排除）——
        'packages/geek-auto-start-chat-with-boss/index.mjs',
        // —— Playwright 迁移试点：BOSS 登录主脚本 / 浏览器基座 / 自检 / 运行入口（浏览器+BOSS
        //    强耦合，无法脱站单测；反检测由 anti-detection-selfcheck.mjs 本地自检、登录采集由人工验收）——
        'packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs',
        'packages/launch-bosszhipin-login-page-with-preload-extension/init-browser.mjs',
        'packages/launch-bosszhipin-login-page-with-preload-extension/login-playwright.mjs',
        'packages/launch-bosszhipin-login-page-with-preload-extension/anti-detection-selfcheck.mjs',
        'packages/launch-bosszhipin-login-page-with-preload-extension/run-login.mjs',
        'packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/**',
        'packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/**',
        // —— main/flow 其余流程为 Electron 窗口/浏览器/守护编排（登录页启动、
        //    BOSS 站点注入、依赖下载窗口、设置窗口、守护拉起），无独立纯逻辑，
        //    由 Playwright E2E 覆盖（e2e-testing 能力）——
        'packages/ui/src/main/flow/**',
        // —— 纯类型，无可执行逻辑 ——
        '**/*.d.ts',
        '**/types.ts',
        // —— Electron 主入口 / 纯窗口与引导装配：无有效纯逻辑，交 E2E 覆盖 ——
        'packages/ui/src/main/index.ts',
        'packages/ui/src/main/features/first-launch-notice-window.ts', // 纯开窗+IPC 装配
        'packages/ui/src/main/features/open-browser-download-window.ts', // 纯开窗+IPC 装配
        'packages/ui/src/main/features/login-with-cookie-assistant.ts', // 纯开窗+IPC 装配
        'packages/ui/src/main/window/**', // BrowserWindow 工厂，纯 Electron API 装配
        'packages/ui/src/main/utils/gtag/**', // GA4 埋点装配（网络/electron 环境）
        'packages/ui/src/main/utils/worker.ts', // Electron worker 引导
        'packages/ui/src/preload/**', // contextBridge 桥接装配
        'packages/ui/src/renderer/src/main.ts', // Vue 应用引导挂载
        'packages/ui/src/renderer/src/App.vue', // 根壳组件
        // —— BOSS 自动开聊页面（renderer）：与已排除的 BOSS 自动开聊主脚本强耦合、
        //    ~3600 行运行态 UI，交 E2E ——
        'packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/**',
        // —— 纯浏览器/启动窗口壳（依赖 Chromium 下载/查找与启动引导，无独立可测
        //    逻辑）：交 E2E ——
        'packages/ui/src/renderer/src/page/BrowserAssistant/**',
        'packages/ui/src/renderer/src/page/BrowserAutoFind/**',
        'packages/ui/src/renderer/src/page/BrowserDownloadProgress/**',
        'packages/ui/src/renderer/src/page/BootstrapSplash/**',
        // 其余 page 视图（LLM 配置/职位条件/简历/数据库视图 tab/首启/cookie 助手等）
        // 改由 @vue/test-utils 组件测覆盖（见各 *.test.ts）
        // —— 构建/配置/脚本，非运行时源码 ——
        '**/*.config.{ts,js,mjs,cjs}',
        'packages/ui/scripts/**',
        // —— 通用排除 ——
        ...COMMON_EXCLUDE,
        '**/build/**',
        '**/resources/**',
        '**/*.{test,spec}.*',
        'test/**',
        'e2e/**'
      ]
    }
  }
})
