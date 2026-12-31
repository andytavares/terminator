import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    // The SDK and the design system are source-only TypeScript (and CSS, `?raw`),
    // so they are bundled instead of left to be required from node_modules.
    plugins: [
      externalizeDepsPlugin({
        exclude: ['@terminator/extension-sdk', '@terminator/extension-ui'],
      }),
    ],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'packages/core-main/src/index.ts'),
          // The extension host, a utilityProcess main starts (ADR 094).
          'extension-host': resolve(__dirname, 'packages/core-main/src/extensions/host/entry.ts'),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'packages/core-main/src/preload.ts'),
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].js',
        },
      },
    },
  },
  renderer: {
    // electron-vite's default renderer root is src/renderer; the renderer lives in its own package.
    root: resolve(__dirname, 'packages/core-renderer/src'),
    plugins: [react()],
    define: {
      'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    },
    build: {
      // electron-vite leaves renderers unminified by default; parsing less on
      // every window open is the point, so the renderer is minified.
      minify: 'esbuild',
      // Loaded from disk by Electron, so Vite's 500 kB default (a download-size
      // heuristic) is replaced by a budget on the largest chunk: the app shell
      // is 892 kB (Home and Overview load as their own chunks). A chunk past it warns, and CI fails the build on any warning.
      chunkSizeWarningLimit: 970,
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'packages/core-renderer/src/index.html'),
        },
        // Since rolldown 1.3 (Vite 8.4) this pass moves lazy chunks into the entry chunk,
        // which grows it from 491 kB to 1,358 kB, past the budget above.
        experimental: { chunkOptimization: { avoidRedundantChunkLoads: false } },
      },
    },
  },
})
