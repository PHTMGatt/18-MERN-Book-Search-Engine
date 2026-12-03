import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Newer Node versions ship their own global localStorage, which hides jsdom's.
const nodeWebStorageFlag = process.allowedNodeEnvironmentFlags.has('--experimental-webstorage')
  ? ['--no-experimental-webstorage']
  : []

// Unit/component tests run in jsdom (no browser, no server).
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    restoreMocks: true,
    execArgv: nodeWebStorageFlag,
  },
})
