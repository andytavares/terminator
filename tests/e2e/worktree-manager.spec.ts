import { test, expect } from '@playwright/test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { closeApp, createWorkspace, e2eTempDir, launchApp, type AppHandle } from './helpers'
import { git, gitView, makeRepoWithRemote, writeFile } from './git-harness'

// What only a rendered window shows: the Worktrees section of the Git band tab fits a small
// window with no sideways scroll, and removing a worktree with untracked files finishes.

let handle: AppHandle
let repo: string
let bare: string

const DIRTY = 'feat/devcontainer-with-a-long-branch-name-that-must-truncate'

test.beforeEach(async () => {
  ;({ repo, bare } = makeRepoWithRemote('terminator-e2e-worktrees'))
  git(repo, 'worktree', 'add', '--quiet', join(repo, '.worktrees/devcontainer'), '-b', DIRTY)
  writeFile(join(repo, '.worktrees/devcontainer'), '.devcontainer/devcontainer.json', '{}\n')
  handle = await launchApp(e2eTempDir('worktrees-'))
  await createWorkspace(handle.page, 'widgets', repo)
  await handle.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(800, 600)
  )
})

test.afterEach(async () => {
  await closeApp(handle)
  for (const dir of [repo, bare]) rmSync(dir, { recursive: true, force: true })
})

test('the Worktrees section fits a small window and removes a worktree with untracked files', async () => {
  await handle.page
    .getByRole('navigation', { name: 'Places' })
    .getByRole('button', { name: 'Git', exact: true })
    .click()
  const view = await gitView(handle, 'reviews')
  await view.getByRole('tab', { name: 'Worktrees' }).click()
  const group = view.getByRole('group', { name: 'widgets' })
  await expect(group).toBeVisible()
  const dirtyRow = view.getByRole('row').filter({ hasText: DIRTY })
  await expect(dirtyRow.getByText('1 uncommitted change')).toBeVisible()

  const overflow = await view.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll<HTMLElement>('.wt-view')].map(
      (el) => el.scrollWidth - el.clientWidth
    )
  )
  expect(overflow.every((extra) => extra <= 0)).toBe(true)
  await handle.page.screenshot({ path: test.info().outputPath('worktrees-800.png') })

  await view.getByRole('button', { name: `Remove ${DIRTY}` }).click()
  await view
    .getByRole('dialog')
    .getByRole('button', { name: /^Remove/ })
    .click()
  await expect(view.getByRole('status')).toContainText('Removed 1 worktree.')
  expect(git(repo, 'worktree', 'list')).not.toContain('devcontainer')
})
