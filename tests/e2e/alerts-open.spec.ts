import { test, expect, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  addAndSelectProject,
  closeApp,
  createWorkspace,
  e2eTempDir,
  launchApp,
  type AppHandle,
} from './helpers'
import { extensionPage, invokeChannel } from './extension-page'
import { runInVisibleTerminal } from './session-views'
import { openVault, VAULT_URL } from './task-vault-harness'

// A click on an alert crosses the renderer, main and, for the Vault, the extension host and a
// view that does not exist yet (ADR 190).

const TASK = 'Renew the signing certificate'

let handle: AppHandle

test.afterEach(async () => {
  await closeApp(handle)
})

const sessionTabs = (page: Page) => page.locator('.tab-bar__tab--session')

test('a terminal that keeps ringing raises one alert, and the alert opens it', async () => {
  handle = await launchApp()
  const { page } = handle
  await createWorkspace(page, 'Bells', e2eTempDir('bells-'))
  await addAndSelectProject(page, 'Bells', 'alpha')
  const gate = join(e2eTempDir('bell-gate-'), 'ring')
  await runInVisibleTerminal(
    page,
    `until test -e '${gate}'; do sleep 0.1; done; printf '\\a%.0s' 1 2 3 4 5 6 7 8 9 10 11 12`
  )
  await page.keyboard.press('Meta+t')
  await expect(sessionTabs(page)).toHaveCount(2)
  await expect(sessionTabs(page).nth(1)).toHaveClass(/tab-bar__tab--active/)

  writeFileSync(gate, '')
  await expect(sessionTabs(page).first().locator('.alert-badge--tab')).toHaveText('12')
  const toast = page.locator('.tmui-toast').filter({ hasText: 'needs attention' })
  await expect(toast).toHaveCount(1)
  await toast.getByRole('button', { name: /needs attention/ }).click()
  await expect(sessionTabs(page).first()).toHaveClass(/tab-bar__tab--active/)
})

test('a due alert opens its task in the inbox, in a Vault not opened before', async () => {
  handle = await launchApp()
  const { userDataDir } = handle
  const vault = await openVault(handle)
  await invokeChannel(vault, 'task-vault:vault:capture', { text: `${TASK} due:2026-01-02` })
  await closeApp(handle)

  // The start announces what is overdue.
  handle = await launchApp(userDataDir)
  const { page } = handle
  await page.getByRole('button', { name: /^Notifications/ }).click()
  const alert = page.locator('.notif-item').filter({ hasText: `Overdue: ${TASK}` })
  await alert.getByRole('button', { name: /^Overdue/ }).click()
  await expect(
    page.getByRole('radiogroup', { name: 'Vault sections' }).getByRole('radio', { name: /^Inbox/ })
  ).toHaveAttribute('aria-checked', 'true')
  const view = await extensionPage(handle, VAULT_URL)
  await expect(view.getByRole('heading', { name: TASK })).toBeVisible()
})
