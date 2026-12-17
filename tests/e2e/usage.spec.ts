import { test, expect } from '@playwright/test'
import { AppHandle, launchApp, closeApp, runQuickActionFromPanel } from './helpers'
import { openOverview } from './session-views'

// Feature usage, against the running app: a screen the operator opens is counted, and the Usage
// screen, opened from Quick Actions, shows it as used, and fits a 1024 wide window. Addressed by
// role and name.

test('a screen the operator opens shows as used on the Usage screen', async () => {
  const handle: AppHandle = await launchApp()
  try {
    const { page } = handle
    await openOverview(page)
    await runQuickActionFromPanel(page, 'Usage')
    await expect(
      page.getByRole('heading', { level: 1, name: /^You use \d+ of \d+ features\.$/ })
    ).toBeVisible()
    const overview = page.getByRole('row', { name: /^Wall / })
    await expect(overview.getByRole('cell', { name: 'Used', exact: true })).toBeVisible()
    await expect(overview.getByRole('cell', { name: '1', exact: true })).toBeVisible()
    // At 1024 wide the table's headings wrap, so the page never scrolls sideways.
    await handle.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1024, 800)
    )
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1024)
    const body = page.locator('.usage__body')
    await expect
      .poll(() => body.evaluate((element) => element.scrollWidth - element.clientWidth))
      .toBeLessThanOrEqual(1)
  } finally {
    await closeApp(handle)
  }
})
