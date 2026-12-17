import { expect, type Locator, type Page } from '@playwright/test'
import { openSettingsSection } from './helpers'

// An extension's own page in Settings → Extensions, opened from Configure in its menu,
// and one setting's row on it, found by the label the extension declared.

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The extension's entry in Settings → Extensions, by the name it is listed under. */
function extensionEntry(page: Page, name: string): Locator {
  return page
    .locator('.extension-item-wrapper')
    .filter({ has: page.locator('.extension-item__name', { hasText: new RegExp(`^${name}$`) }) })
}

/** The row of the setting whose label starts with `label`. */
export function settingRow(panel: Locator, label: string): Locator {
  return panel.locator('.extension-setting-row').filter({
    has: panel.page().locator('.extension-setting-row__label', {
      hasText: new RegExp(`^${escaped(label)}`),
    }),
  })
}

/** Opens Settings on the extension's own settings page and returns its entry. */
export async function openExtensionSettings(page: Page, name: string): Promise<Locator> {
  await openSettingsSection(page, 'Extensions')
  const entry = extensionEntry(page, name)
  const panel = entry.locator('.extension-settings-panel')
  // Configure toggles the panel, so it is picked only while the panel is shut. The panel mounts
  // once the extension's schema has loaded, so the menu is read for which item it offers.
  await entry.getByRole('button', { name: `Actions for ${name}` }).click()
  const configure = page.getByRole('menuitem', { name: 'Configure', exact: true })
  const hide = page.getByRole('menuitem', { name: 'Hide settings', exact: true })
  await expect(configure.or(hide)).toBeVisible()
  if (await configure.isVisible()) await configure.click()
  else await page.keyboard.press('Escape')
  await expect(panel).toBeVisible()
  return entry
}
