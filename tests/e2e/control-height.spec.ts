import { test, expect, type Page } from '@playwright/test'
import {
  AppHandle,
  addAndSelectProject,
  closeApp,
  closeSettingsPanel,
  createWorkspace,
  e2eTempDir,
  launchApp,
  openSettingsSection,
} from './helpers'
import { offHeightFieldsOn } from './control-alignment'
import { openHome, openOverview } from './session-views'

// Every single-line field and select is one height, `--tm-control-height`, on every core screen.
// Two fields only line up when each is that height: a search box and a select beside it in the
// Inbox header were 30px and 22px, and a pairwise check missed it because the input is wrapped.

let handle: AppHandle

test.beforeAll(async () => {
  handle = await launchApp()
  await createWorkspace(handle.page, 'Fields', e2eTempDir('fields-'))
  await addAndSelectProject(handle.page, 'Fields', 'one-height')
})

test.afterAll(async () => {
  await closeApp(handle)
})

async function showSidebarAs(page: Page, mode: 'inbox' | 'tree'): Promise<void> {
  await openSettingsSection(page, 'Interface')
  await page.locator('#sidebar-mode').selectOption(mode)
  await closeSettingsPanel(page)
  // The Inbox loads lazily and the tree is hidden while it shows: wait for the one asked for.
  const inboxControls = page.locator('.inbox__controls')
  if (mode === 'inbox') await expect(inboxControls).toBeVisible()
  else await expect(page.locator('.branch-row').first()).toBeVisible()
  if (mode === 'tree') await expect(inboxControls).toHaveCount(0)
}

async function screensOffHeight(page: Page): Promise<string[]> {
  await openHome(page)
  const found = await offHeightFieldsOn(page, 'Home')
  await openOverview(page)
  found.push(...(await offHeightFieldsOn(page, 'Overview')))
  await showSidebarAs(page, 'inbox')
  found.push(...(await offHeightFieldsOn(page, 'Inbox')))
  await showSidebarAs(page, 'tree')
  await page.keyboard.press('ControlOrMeta+n')
  const launcher = page.getByRole('dialog', { name: 'Start work' })
  await expect(launcher).toBeVisible()
  for (const tab of ['My tickets', 'Prompt', 'Branch', 'Terminal']) {
    const tabButton = launcher.getByRole('tab', { name: tab, exact: true })
    await tabButton.click()
    await expect(tabButton).toHaveAttribute('aria-selected', 'true')
    found.push(...(await offHeightFieldsOn(page, `Start work: ${tab}`)))
  }
  // Escape closes the dialog it is pressed in, so the dialog must hold the focus first.
  await expect(launcher.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(launcher).toBeHidden()
  return found
}

async function settingsOffHeight(page: Page): Promise<string[]> {
  const found: string[] = []
  for (const section of [
    'Appearance',
    'Terminal',
    'Interface',
    'This workspace',
    'Integrations',
    'Extensions',
  ]) {
    await openSettingsSection(page, section)
    found.push(...(await offHeightFieldsOn(page, `Settings: ${section}`)))
  }
  await closeSettingsPanel(page)
  return found
}

test('every field and select on the core screens is one height', async () => {
  const { page } = handle
  const found = [...(await screensOffHeight(page)), ...(await settingsOffHeight(page))]
  expect(found).toEqual([])
})

// The search box shares a 192px sidebar with the nav: a fixed-width field rule loaded later once
// pushed it past the sidebar's edge.
test('the settings search box fits inside the settings sidebar', async () => {
  const { page } = handle
  await openSettingsSection(page, 'Appearance')
  const search = await page.getByRole('searchbox', { name: 'Search settings' }).boundingBox()
  const sidebar = await page.locator('.settings-panel__sidebar').boundingBox()
  await closeSettingsPanel(page)
  expect(search!.x + search!.width).toBeLessThanOrEqual(sidebar!.x + sidebar!.width)
})
