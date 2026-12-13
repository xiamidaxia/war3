import { defineConfig } from 'vite'
import { resolve } from 'node:path'

// The original reader is a secondary entry, never part of the new game's startup path.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        index: resolve('index.html'),
        ...(process.env.VALE_ONLY ? {} : { legacy: resolve('legacy.html') }),
      },
    },
  },
})
