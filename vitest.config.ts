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
        resolve: {
          alias: {
            // 测试一律解析到 daemon 的**源码**，不要经包名落到 dist。
            //
            // 两个后果，第二个更严重：
            //  1) 经包名导入会把同一份代码加载成第二个模块实例，src 的覆盖率被稀释
            //     ——task-manager.service.ts 曾因此显示 8.69%，而它其实被集成测试
            //     充分驱动过；
            //  2) `pnpm test:unit` **不会**重建 daemon（只有 pnpm start 里有 build），
            //     所以改完 src 直接跑单测，测的是**旧 dist**。绿灯不代表新代码对。
            '@geekgeekrun/daemon': path.resolve(import.meta.dirname, 'packages/daemon/src/index.ts')
          }
        },
        test: {
          name: 'node',
          environment: 'node',
          setupFiles: ['./test/setup/home-isolation.ts'],
          include: [
            'packages/client-sdk/**/*.{test,spec}.{ts,mjs,js}',
            'packages/daemon/src/**/*.{test,spec}.{ts,mjs,js}',
            'packages/protocol/**/*.{test,spec}.{ts,mjs,js}',
            'packages/utils/**/*.{test,spec}.{ts,mjs,js}',
            'packages/sqlite-plugin/**/*.{test,spec}.{ts,mjs,js}',
            'packages/mcp-server/**/*.{test,spec}.{ts,mjs,js}',
            'packages/dingtalk-plugin/**/*.{test,spec}.{ts,mjs,js}',
            'packages/laodeng/**/*.{test,spec}.{ts,mjs,js}',
            'packages/geek-auto-start-chat-with-boss/**/*.{test,spec}.{ts,mjs,js}',
            'packages/mock-boss-site/**/*.{test,spec}.{ts,mjs,js}',
            'packages/launch-bosszhipin-login-page-with-preload-extension/**/*.{test,spec}.{ts,mjs,js}',
            'packages/ui/src/main/**/*.{test,spec}.{ts,mjs,js}',
            'packages/ui/src/preload/**/*.{test,spec}.{ts,mjs,js}',
            'packages/ui/src/common/**/*.{test,spec}.{ts,mjs,js}',
            // 发布/构建脚本的纯逻辑单测（scripts 本身不计入覆盖率分母）
            'packages/ui/scripts/**/*.{test,spec}.{ts,mjs,js}',
            'scripts/**/*.{test,spec}.{ts,mjs,js}'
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
          // 挂载完整 Element Plus 表单/下拉的组件测试在 CI 慢 runner（尤其 macOS）上
          // 单次挂载/交互会超过 Vitest 默认 5s；放宽超时避免误报，逻辑不变。
          testTimeout: 20000,
          hookTimeout: 20000,
          setupFiles: ['./test/setup/home-isolation.ts', './test/setup/vue.ts'],
          include: [
            'packages/ui/src/renderer/**/*.{test,spec}.{ts,mjs,js}',
            // landing-page 只测与框架无关的协议逻辑；Vue 2 组件由安装器冒烟 + 首启 E2E 覆盖，
            // 不在根 vitest（Vue 3 插件）里加载。
            'packages/landing-page/src/agreement.test.ts'
          ],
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
        'packages/client-sdk/**/*.mjs',
        'packages/daemon/src/**/*.ts',
        'packages/protocol/**/*.{mjs,js,ts}',
        'packages/utils/**/*.{mjs,js,ts}',
        'packages/sqlite-plugin/src/**/*.ts',
        // MCP 曾经不在覆盖范围内：40 条测试全绿，入口却 `__dirname is not defined`。
        // 加进来不是为了让数字好看，而是让「有代码没被任何测试加载」这件事在门槛上可见。
        'packages/mcp-server/src/**/*.ts',
        'packages/dingtalk-plugin/**/*.mjs',
        'packages/laodeng/**/*.js',
        'packages/geek-auto-start-chat-with-boss/**/*.mjs',
        'packages/launch-bosszhipin-login-page-with-preload-extension/**/*.mjs',
        'packages/ui/src/**/*.{ts,vue,js}',
        // landing-page：页面入口 / 路由 / Vue 2 SFC 是薄装配，交安装器冒烟与首启 E2E；
        // 这里只把可单测的协议逻辑纳入覆盖率。
        'packages/landing-page/src/agreement.ts'
      ],
      exclude: [
        // —— 「同一份代码被加载成两个模块实例、覆盖率被稀释成两半」这个坑，
        //    此前记在已删除的 packages/pm 条目下。它现在发生在 daemon 上，
        //    处理方式见下方 resolve.alias 的 `@geekgeekrun/daemon`：
        //    测试一律解析到 src，不要经包名落到 dist。——
        // —— 完全依赖 BOSS 直聘、无法脱站测试的主脚本（提案明确排除）——
        'packages/geek-auto-start-chat-with-boss/index.mjs',
        // —— Playwright 迁移试点：BOSS 登录主脚本 / 浏览器基座 / 自检 / 运行入口（浏览器+BOSS
        //    强耦合，无法脱站单测；反检测由 anti-detection-selfcheck.mjs 本地自检、登录采集由人工验收）——
        'packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs',
        'packages/launch-bosszhipin-login-page-with-preload-extension/init-browser.mjs',
        // 自动开聊迁移后基座移到 utils；仍是真实浏览器启动装配，交 anti-detection
        // 与自动开聊 E2E 覆盖，无法脱站单测。
        'packages/utils/playwright/init-browser.mjs',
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
        'packages/ui/src/main/features/oobe/ipc.ts', // 纯 IPC 装配（浏览器/登录/网络测试），交 OOBE E2E
        'packages/ui/src/main/features/oobe/window.ts', // 纯开窗 + 完成 Promise 装配，交 OOBE E2E
        'packages/ui/src/main/features/open-browser-download-window.ts', // 纯开窗+IPC 装配
        'packages/ui/src/main/features/login-with-cookie-assistant.ts', // 纯开窗+IPC 装配
        'packages/ui/src/main/window/**', // 现仅剩 1-2 行的 re-export 垫片，实现已移至 features/*/window.ts
        // —— 助手窗口工厂：纯 BrowserWindow 装配（建窗、loadURL、show/focus），交 E2E ——
        //    这些文件原本就在上面那条 `main/window/**` 的排除范围内，d5f0fdb 把它们
        //    拆到 features/<name>/window.ts 之后，**排除规则没跟着搬**，于是 6 个文件
        //    以 0% 覆盖进入分母。这里是把排除跟到新路径，不是为了凑数字放宽标准：
        //    同目录下有真实逻辑的 ipc.ts / standalone.ts **不在**排除之列。
        'packages/ui/src/main/features/*/window.ts',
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
        // —— 配置向导（OOBE）整窗引导视图：页面/步骤/共用样式是薄装配，纯逻辑在
        //    model.ts（有单测），交互全链路交 e2e/oobe-onboarding.spec.ts ——
        'packages/ui/src/renderer/src/page/Oobe/**/*.vue',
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
