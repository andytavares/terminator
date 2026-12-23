import { test, expect, type Locator } from '@playwright/test'
import {
  addAndSelectProject,
  closeApp,
  createWorkspace,
  e2eTempDir,
  launchApp,
  type AppHandle,
} from './helpers'
import { openHome, runInVisibleTerminal } from './session-views'

// "Needs you" once wrapped to "Needs" over "you" beside its key hints in a 1240px window.
// Every Home section heading stays on one line, and each key hint breaks only between pairs.

const WINDOW_SIZES = [
  { width: 1240, height: 900 },
  { width: 800, height: 500 },
]
const THEMES = ['dark', 'light'] as const
const QUESTION =
  "clear; printf ' Do you want to create BoardScreen.tsx?\\n \\342\\235\\257 1. Yes\\n   2. Yes, and allow edits this session\\n   3. No\\n'"

let handle: AppHandle

test.beforeAll(async () => {
  handle = await launchApp()
  const { page } = handle
  await createWorkspace(page, 'Headings', e2eTempDir('home-headings-'))
  await addAndSelectProject(page, 'Headings', 'alpha')
  await runInVisibleTerminal(page, QUESTION)
  await openHome(page)
  await expect(page.getByRole('region', { name: 'Needs you' })).toContainText('BoardScreen.tsx')
})

test.afterAll(async () => {
  await closeApp(handle)
})

/** The names of `items` drawn on more than one line: two of their boxes share no height. */
async function wrapped(items: Locator): Promise<string[]> {
  return items.evaluateAll((elements) =>
    elements.flatMap((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const rects = [...range.getClientRects()].filter((rect) => rect.height > 0)
      const lowestTop = Math.max(...rects.map((rect) => rect.top))
      const highestBottom = Math.min(...rects.map((rect) => rect.bottom))
      return lowestTop >= highestBottom ? [element.textContent ?? ''] : []
    })
  )
}

async function showAt(size: { width: number; height: number }, theme: string): Promise<void> {
  await handle.app.evaluate(
    ({ BrowserWindow }, { width, height }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(width, height),
    size
  )
  await expect.poll(() => handle.page.evaluate(() => window.innerWidth)).toBe(size.width)
  await handle.page.evaluate(
    (name) => document.documentElement.setAttribute('data-theme', name),
    theme
  )
}

for (const size of WINDOW_SIZES) {
  for (const theme of THEMES) {
    test(`in a ${size.width}x${size.height} window, ${theme}: headings and key hints keep one line`, async () => {
      await showAt(size, theme)
      const home = handle.page.getByRole('region', { name: 'Home', exact: true })
      const keys = home.locator('.move__key')

      expect(await wrapped(home.getByRole('heading', { level: 2 }))).toEqual([])
      await expect(keys).toHaveCount(6)
      expect(await wrapped(keys)).toEqual([])
    })
  }
}
