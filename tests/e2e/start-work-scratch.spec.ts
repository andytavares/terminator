import { test, expect, type Page } from '@playwright/test'
import {
  closeApp,
  createWorkspace,
  e2eTempDir,
  launchApp,
  readTerminalRows,
  type AppHandle,
} from './helpers'
import { expectTerminalFocused, openHome } from './session-views'

// A scratch terminal is one press away in Start work, and starts in the home folder even with a
// workspace open.

let handle: AppHandle

test.beforeEach(async () => {
  handle = await launchApp()
  await createWorkspace(handle.page, 'quicknote', e2eTempDir('scratch-workspace-'))
  await openHome(handle.page)
})

test.afterEach(async () => {
  await closeApp(handle)
})

const launcher = (page: Page) => page.getByRole('dialog', { name: 'Start work' })

async function openStartWork(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+KeyN')
  await expect(launcher(page).getByRole('textbox').first()).toBeFocused()
}

/** The focused terminal is the only thing on screen, and its shell runs in the home folder. The
 * shell adds the numbers, so the typed command itself never matches. */
async function expectScratchAtHome(page: Page): Promise<void> {
  await expect(launcher(page)).toBeHidden()
  await expect(page.getByRole('region', { name: 'Home', exact: true })).toBeHidden()
  await expectTerminalFocused(page)
  await page.keyboard.type('[ "$PWD" = "$HOME" ] && echo home-$((40+2))')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await readTerminalRows(page)).join('\n')).toContain('home-42')
}

test('Cmd+Shift+T in Start work closes it and opens one terminal in the home folder', async () => {
  const { page } = handle
  await openStartWork(page)
  await page.keyboard.press('ControlOrMeta+Shift+KeyT')
  await expectScratchAtHome(page)
  await expect(page.locator('.tab-bar__tab--session')).toHaveCount(1)
})

test('the Scratch terminal button in Start work opens a terminal in the home folder', async () => {
  const { page } = handle
  await openStartWork(page)
  await launcher(page)
    .getByRole('button', { name: /^Scratch terminal/ })
    .click()
  await expectScratchAtHome(page)
})

test('Cmd+Shift+T on Home shows the new terminal instead of Home', async () => {
  const { page } = handle
  await page.keyboard.press('ControlOrMeta+Shift+KeyT')
  await expectScratchAtHome(page)
})
