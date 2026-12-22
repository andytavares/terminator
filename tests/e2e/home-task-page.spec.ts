import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { closeApp, createWorkspace, e2eTempDir, launchApp, projectGroup } from './helpers'
import type { AppHandle } from './helpers'
import { openHome } from './session-views'

// The ways out of a task page that only a rendered window shows: its Home button, Escape, the top
// bar's Back and the band's Home (ADR 184). In a narrow window the page still scrolls only up and down.

function gitFolder(): string {
  const folder = e2eTempDir('task-page-')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git(
    '-c',
    'user.name=Demo',
    '-c',
    'user.email=demo@example.com',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'Start'
  )
  return folder
}

let handle: AppHandle

test.beforeEach(async () => {
  handle = await launchApp()
})

test.afterEach(async () => {
  await closeApp(handle)
})

const taskRow = (page: Page) => page.locator('.task-row__name', { hasText: 'main' }).first()
const taskPage = (page: Page) => page.locator('.task-page')

async function leavesBy(page: Page, leave: () => Promise<void>): Promise<void> {
  await taskRow(page).click()
  await expect(taskPage(page)).toBeVisible()
  await leave()
  await expect(taskPage(page)).toHaveCount(0)
  await expect(taskRow(page)).toBeVisible()
}

async function fitsANarrowWindow(page: Page): Promise<void> {
  await taskRow(page).click()
  await handle.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setContentSize(760, 768)
  )
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(760)
  const home = page.getByRole('region', { name: 'Home', exact: true })
  await expect
    .poll(() => home.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1)
}

test('a task opens as a page that Home, Escape and Back leave, and fits a narrow window', async () => {
  const { page } = handle
  await createWorkspace(page, 'reports', gitFolder())
  await projectGroup(page, 'main').click()
  await openHome(page)
  await test.step('the Home button leaves it for Today', () =>
    leavesBy(page, () => taskPage(page).getByRole('button', { name: 'Home', exact: true }).click()))
  await test.step('Escape leaves it for Today', () =>
    leavesBy(page, () => page.keyboard.press('Escape')))
  await test.step("the top bar's Back leaves it for Today", () =>
    leavesBy(page, () => page.getByRole('button', { name: 'Back', exact: true }).click()))
  await test.step("the band's Home leaves it for Today, and Home stays open", () =>
    leavesBy(page, () =>
      page
        .getByRole('navigation', { name: 'Places' })
        .getByRole('button', { name: /^Home/ })
        .click()
    ))
  await test.step('in a 760px window it scrolls only up and down', () => fitsANarrowWindow(page))
})
