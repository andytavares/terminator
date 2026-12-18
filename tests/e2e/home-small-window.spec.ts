import { test, expect } from '@playwright/test'
import { rmSync } from 'node:fs'
import {
  animationsSettled,
  closeApp,
  createWorkspace,
  e2eTempDir,
  launchApp,
  type AppHandle,
} from './helpers'
import { gitView, makeRepoWithRemote } from './git-harness'
import { openHome } from './session-views'

// Layout that only a rendered window shows: Start work and Home stay usable when the window is
// small. Everything else about these screens has renderer tests.

const PROMPT = 'Add a retry to fetchUser'

let handle: AppHandle
let repo: string
let bare: string

// An app and a repository of their own for each test: the first shrinks its window and starts
// work in the repository, which the second must not inherit.
test.beforeEach(async () => {
  ;({ repo, bare } = makeRepoWithRemote('terminator-e2e-small-window'))
  handle = await launchApp(e2eTempDir('small-window-'))
  await createWorkspace(handle.page, 'agents', repo)
})

test.afterEach(async () => {
  await closeApp(handle)
  for (const dir of [repo, bare]) rmSync(dir, { recursive: true, force: true })
})

/** The Repeat form is the tallest Start work gets: its Schedule button stays in the window and the
 *  sentence-and-button row stays at the bottom of the launcher. */
async function theRepeatFormKeepsScheduleOnScreen(): Promise<void> {
  const { page } = handle
  // The button, not Cmd+N: a key goes to the focused terminal on Linux, which keeps it.
  await openHome(page)
  await page.getByRole('button', { name: /^Start work/ }).click()
  const launcher = page.getByRole('dialog', { name: 'Start work' })
  await launcher
    .getByLabel('Tell an agent what to do, or search your tickets and branches')
    .fill(PROMPT)
  await launcher.getByRole('button', { name: /^Options: / }).click()
  await launcher.getByRole('checkbox', { name: 'Work in a new worktree' }).uncheck()
  await launcher.getByRole('button', { name: /^When: / }).click()
  await launcher.getByRole('radio', { name: 'Repeat' }).click()
  await launcher.getByRole('button', { name: 'Every 30 min' }).click()
  await expect(launcher.getByRole('button', { name: /^Schedule/ })).toBeInViewport()
  // The row is read until the form has finished growing to the Repeat controls.
  const gapBelowRow = async (): Promise<number> => {
    const row = await launcher.locator('.start-work__go').boundingBox()
    const dialog = await launcher.boundingBox()
    return row && dialog ? Math.abs(dialog.y + dialog.height - (row.y + row.height)) : Infinity
  }
  await expect.poll(gapBelowRow).toBeLessThan(2)
}

/** The window is small from here on: the app is closed after this test. Returns once the page
 * has the smaller viewport, so a layout read next is the small one. */
async function shrinkTheWindow(): Promise<void> {
  await handle.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(800, 500)
  )
  await expect
    .poll(() => handle.page.evaluate(() => [innerWidth <= 800, innerHeight <= 500]))
    .toEqual([true, true])
}

/** Saved from the Repeat form; in a narrow window long cells wrap and the view never scrolls
 *  sideways. */
async function theScheduledTableFitsANarrowWindow(): Promise<void> {
  const { page } = handle
  const launcher = page.getByRole('dialog', { name: 'Start work' })
  await launcher.getByRole('button', { name: /^Schedule/ }).click()
  await expect(launcher).toBeHidden()
  await openHome(page)
  await page.getByRole('radio', { name: 'Scheduled' }).click()
  const row = page
    .getByRole('table', { name: 'Scheduled runs' })
    .getByRole('row', { name: new RegExp(PROMPT) })
  await expect(row).toBeVisible()
  await shrinkTheWindow()
  const overflow = () =>
    page.locator('.scheduled').evaluate((view) => view.scrollWidth - view.clientWidth)
  await expect.poll(overflow).toBeLessThanOrEqual(1)
  await expect(row.getByRole('button', { name: `Actions for ${PROMPT}` })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'New scheduled run' }).first()).toBeInViewport({
    ratio: 1,
  })
}

/** Insights is taller than a short window, so the wheel must move it; a clipped page never moves. */
async function insightsScrollsInAShortWindow(): Promise<void> {
  const { page } = handle
  await page.getByRole('radio', { name: 'Insights' }).click()
  const firstQuestion = page.getByText('How much shipped?')
  await expect(firstQuestion).toBeVisible()
  await animationsSettled(page)
  const topBefore = (await firstQuestion.boundingBox())?.y ?? 0
  // A bare mouse move: hover() scrolls the element into view itself, even where a person cannot.
  await page.mouse.move(400, topBefore + 40)
  await page.mouse.wheel(0, 2000)
  await expect.poll(async () => (await firstQuestion.boundingBox())?.y ?? 0).toBeLessThan(topBefore)
}

/** The Contributions period picker opens under its button, not at the bottom of the frame. */
async function thePeriodPickerOpensUnderItsButton(): Promise<void> {
  const { page } = handle
  await openHome(page)
  await page.getByRole('radio', { name: 'Insights' }).click()
  const frame = await gitView(handle, 'home')
  const button = frame.getByRole('button', { name: 'This year' })
  await button.click()
  const popover = frame.getByRole('group', { name: 'Period' })
  await expect(popover).toBeVisible()
  // The popover is placed after it first draws: both boxes are read together until it has been.
  const gapUnderButton = async (): Promise<number> => {
    const below = await button.boundingBox()
    const opened = await popover.boundingBox()
    return below && opened ? Math.abs(opened.y - (below.y + below.height)) : Infinity
  }
  await expect.poll(gapUnderButton).toBeLessThan(12)
}

test('Start work and Home fit a small window', async () => {
  await test.step(
    'the Repeat form keeps Schedule on screen and the divider runs to the footer',
    theRepeatFormKeepsScheduleOnScreen
  )
  await test.step(
    'the Scheduled table fits an 800 by 500 window with no sideways scroll',
    theScheduledTableFitsANarrowWindow
  )
  await test.step('Insights scrolls in that short window', insightsScrollsInAShortWindow)
})

test('the Contributions period picker opens under its button', async () => {
  await thePeriodPickerOpensUnderItsButton()
})
