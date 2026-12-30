import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const host = process.env.TAURI_DEV_HOST
const windows = process.env.TAURI_ENV_PLATFORM
  ? process.env.TAURI_ENV_PLATFORM === 'windows'
  : process.platform === 'win32'

export default defineConfig({
  plugins: [vue()],
  define: { __WINDOWS_SKY__: JSON.stringify(windows) },
  // Prevent a Vite reload (and loss of unsaved notes) on the first lazy import.
  optimizeDeps: { include: windows ? ['@tauri-apps/api/window', 'three', 'three/addons/controls/OrbitControls.js'] : [] },
  server: {
    host: host || '127.0.0.1',
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
})
