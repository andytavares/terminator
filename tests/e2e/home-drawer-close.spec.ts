import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { closeApp, createWorkspace, e2eTempDir, launchApp, projectGroup } from './helpers'
import type { AppHandle } from './helpers'
import { openHome } from './session-views'

// The ways out of a task drawer that only a rendered window shows: its Close button, and a press
// on the dim page beside it, which stays at least 48px wide even in a narrow window.

function gitFolder(): string {
  const folder = e2eTempDir('drawer-close-')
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

test('a task drawer closes by its Close button and by a press on the dim page at any width', async () => {
  const { page } = handle
  await createWorkspace(page, 'reports', gitFolder())
  await projectGroup(page, 'main').click()
  await openHome(page)
  const taskRow = page.locator('.task-row__name', { hasText: 'main' }).first()
  const drawer = page.locator('.tmui-drawer')

  await test.step('the Close button closes it', async () => {
    await taskRow.click()
    await drawer.getByRole('button', { name: 'Close' }).click()
    await expect(drawer).toHaveCount(0)
  })

  await test.step('a press on the dim page left of it closes it', async () => {
    await taskRow.click()
    const box = await drawer.boundingBox()
    await page.mouse.click((box?.x ?? 0) / 2, 300)
    await expect(drawer).toHaveCount(0)
  })

  // Opened before the window shrinks: at 560px the sidebar leaves Home too narrow to show the row.
  await test.step('in a 560px window it leaves 48px of dim page, and a press there closes it', async () => {
    await taskRow.click()
    await handle.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setContentSize(560, 768)
    )
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(560)
    await expect.poll(async () => (await drawer.boundingBox())?.x ?? 0).toBeGreaterThanOrEqual(48)
    await page.mouse.click(20, 300)
    await expect(drawer).toHaveCount(0)
  })
})
