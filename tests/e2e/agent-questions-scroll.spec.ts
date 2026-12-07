import { test, expect, chromium, type Browser, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extensionBaseCss } from './extension-base-css'

// The agent's questions laid out by the real AgentView and its stylesheet in plain Chromium
// (no Electron): only a rendered document shows whether the wheel reaches the last question.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

let browser: Browser
let page: Page

test.beforeAll(async () => {
  const out = await build({
    entryPoints: [join(ROOT, 'tests/e2e/agent-questions-scroll.entry.tsx')],
    bundle: true,
    write: false,
    outdir: 'out',
    format: 'iife',
    jsx: 'automatic',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.wasm': 'empty', '.svg': 'empty' },
    logLevel: 'silent',
  })
  const js = out.outputFiles.find((f) => f.path.endsWith('.js'))?.text ?? ''
  const css = out.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? ''
  browser = await chromium.launch()
  page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
  await page.setContent(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>questions</title>' +
      `<style>${extensionBaseCss(ROOT)}</style><style>${css}</style>` +
      '<style>body { margin: 0 } #app { display: flex; height: 100vh }</style>' +
      '</head><body><div id="app"></div></body></html>'
  )
  await page.addScriptTag({ content: js })
})

test.afterAll(async () => {
  await browser?.close()
})

test('the wheel reaches the last of many questions, and Submit sends its answer', async () => {
  const redis = page.getByRole('button', { name: 'Redis' })
  const submit = page.getByRole('button', { name: 'Submit' })
  await expect(redis).toHaveCount(10)
  await expect(submit).not.toBeInViewport()
  await expect(page.getByLabel('Message the agent')).toBeInViewport()

  // A person scrolls with the wheel; scrollIntoView would also move a box that hides its overflow.
  await redis.first().hover()
  await page.mouse.wheel(0, 5000)
  await expect(submit).toBeInViewport()
  await expect(page.getByLabel('Message the agent')).toBeInViewport()

  await redis.last().click()
  await submit.click()
  await expect
    .poll(() => page.evaluate(() => window.__ANSWERS__))
    .toEqual([{ sessionId: 'agent-1', requestId: 'questions-1', content: { question_9: 'Redis' } }])
})
