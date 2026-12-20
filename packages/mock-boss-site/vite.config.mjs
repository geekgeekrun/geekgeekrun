import { defineConfig } from 'vite'
import vue2 from '@vitejs/plugin-vue2'
import { mockBossApiPlugin } from './server/mock-api-plugin.mjs'

export default defineConfig({
  plugins: [vue2(), mockBossApiPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true
  }
})
