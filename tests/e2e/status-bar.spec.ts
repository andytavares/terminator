import { test, expect } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AppHandle, addAndSelectProject, closeApp, createWorkspace, launchApp } from './helpers'

// The status bar runs across the whole bottom of the window, and the band, the deck and the stage
// all end above it (ADR 185). Layout exists only in a real window, so this stays end to end.

let handle: AppHandle

test.beforeAll(async () => {
  const profile = mkdtempSync(join(tmpdir(), 'terminator-e2e-status-bar-'))
  writeFileSync(
    join(profile, 'settings.json'),
    JSON.stringify({ global: { ui: { showMetricsBar: true } } })
  )
  handle = await launchApp(profile)
  const folder = mkdtempSync(join(tmpdir(), 'terminator-e2e-status-bar-ws-'))
  await createWorkspace(handle.page, 'Bar', folder)
  await addAndSelectProject(handle.page, 'Bar', 'bar-branch')
  await expect(handle.page.locator('.terminal-pane').first()).toBeVisible()
})

test.afterAll(async () => closeApp(handle))

/** Where the bar and the three columns above it sit, in window pixels. */
function layout() {
  return handle.page.evaluate(() => {
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
    const bar = rect('.app-status-bar')
    return {
      barLeft: bar.left,
      barRight: bar.right,
      barBottom: bar.bottom,
      windowWidth: document.documentElement.clientWidth,
      windowHeight: document.documentElement.clientHeight,
      bandClear: rect('.app-band').bottom <= bar.top,
      deckClear: rect('.unified-sidebar').bottom <= bar.top,
      stageClear: rect('.app-stage').bottom <= bar.top,
    }
  })
}

test('the status bar spans the bottom of the window, under every column', async () => {
  const { windowWidth, windowHeight, ...measured } = await layout()
  expect(measured).toEqual({
    barLeft: 0,
    barRight: windowWidth,
    barBottom: windowHeight,
    bandClear: true,
    deckClear: true,
    stageClear: true,
  })
})

test('with the deck hidden, the stage still ends above the status bar', async () => {
  await handle.page.getByRole('button', { name: 'Hide deck (⌘B)' }).click()
  await expect(handle.page.locator('.unified-sidebar--hidden')).toHaveCount(1)
  const { stageClear } = await layout()
  expect(stageClear).toBe(true)
})
