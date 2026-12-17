import { test, expect, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  AppHandle,
  addAndSelectProject,
  closeApp,
  createWorkspace,
  e2eTempDir,
  launchApp,
} from './helpers'
import { openHome, runInVisibleTerminal } from './session-views'

const sessionTabs = (page: Page) => page.locator('.tab-bar__tab--session')

/** Rings the bell in `tab` after the spec has moved to `from`, then waits for its Needs you mark. */
async function ringWhileAway(page: Page, tab: number, from: number): Promise<void> {
  const gate = join(e2eTempDir('jump-gate-'), 'ring')
  await sessionTabs(page).nth(tab).click()
  await runInVisibleTerminal(page, `until test -e '${gate}'; do sleep 0.1; done; printf '\\a'`)
  await sessionTabs(page).nth(from).click()
  writeFileSync(gate, '')
  await expect(
    sessionTabs(page).nth(tab).locator('.tab-bar__state[aria-label="Needs you"]')
  ).toBeVisible()
}

test.describe('⌘⇧A jumps to the session that needs you', () => {
  let handle: AppHandle

  test.beforeAll(async () => {
    handle = await launchApp()
  })

  test.afterAll(async () => {
    await closeApp(handle)
  })

  test('from a focused terminal and from Home', async () => {
    const { page } = handle
    await createWorkspace(page, 'Jump', e2eTempDir('jump-'))
    await addAndSelectProject(page, 'Jump', 'alpha')
    await page.keyboard.press('Meta+t')
    await expect(sessionTabs(page)).toHaveCount(2)

    await test.step('a focused terminal hands the key to the app', async () => {
      await ringWhileAway(page, 1, 0)
      await page.locator('.terminal-pane').filter({ visible: true }).click()
      await page.keyboard.press('Meta+Shift+A')
      await expect(sessionTabs(page).nth(1)).toHaveClass(/tab-bar__tab--active/)
    })

    await test.step('Home leaves for the session that rang', async () => {
      await ringWhileAway(page, 0, 1)
      await openHome(page)
      await page.keyboard.press('Meta+Shift+A')
      await expect(page.getByRole('region', { name: 'Home', exact: true })).toBeHidden()
      await expect(sessionTabs(page).nth(0)).toHaveClass(/tab-bar__tab--active/)
    })
  })
})
