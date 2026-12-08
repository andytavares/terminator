import { test, expect } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, launchApp, projectGroup, type AppHandle } from './helpers'
import { git, makeRepoWithRemote, openGitTab, openRepo, writeFile } from './git-harness'
import type { ExtensionView } from './extension-page'
import { writeFenceUntilReported } from './file-watch-fence'

/** The Git tab follows its repository through the file watch: nothing here is done in the app,
 * and the tab has no timer to notice it with. Before each change a fence is written, on each look,
 * until the tab lists it (writeFenceUntilReported): then the watch that sees the change is armed.
 * Each change is made once after its fence, so only that change's own event can show it. */

/** Untracked before the app starts, so staging one later changes only git's own files. Each
 * checkout's names carry its branch: both tabs list files, and a name that is the same in both
 * would be found in the tab of the checkout looked at before. */
const prepared = (branch: string): string[] =>
  Array.from({ length: 30 }, (_unused, index) => `${branch}-prepared-${index}.txt`)

let handle: AppHandle
const directories: string[] = []

/** A checkout the app opens, and the branch its sidebar row is found by. */
interface Checkout {
  path: string
  branch: string
}

function ownCheckout(): Checkout {
  const { repo, bare } = makeRepoWithRemote('terminator-e2e-watch')
  directories.push(repo, bare)
  git(repo, 'branch', '-m', 'watched')
  return { path: repo, branch: 'watched' }
}

/** A linked worktree, whose index lives in the main checkout's .git, outside it. */
function linkedWorktree(): Checkout {
  const { repo, bare } = makeRepoWithRemote('terminator-e2e-watch-main')
  const worktree = join(mkdtempSync(join(tmpdir(), 'terminator-e2e-linked-')), 'linked')
  directories.push(repo, bare, worktree)
  git(repo, 'worktree', 'add', '--quiet', '-b', 'linked', worktree)
  return { path: worktree, branch: 'linked' }
}

let own: Checkout
let linked: Checkout

test.beforeAll(async () => {
  own = ownCheckout()
  linked = linkedWorktree()
  for (const checkout of [own, linked]) {
    for (const file of prepared(checkout.branch)) writeFile(checkout.path, file, 'prepared\n')
  }
  handle = await launchApp()
  await openRepo(handle, 'Watched', own.path)
  await openRepo(handle, 'Linked', linked.path)
})

test.afterAll(async () => {
  await closeApp(handle)
  for (const directory of directories) rmSync(directory, { recursive: true, force: true })
})

const stagedGroup = (view: ExtensionView) => view.getByRole('group', { name: /^Staged \(/ })

async function gitTabOf(checkout: Checkout): Promise<ExtensionView> {
  await projectGroup(handle.page, checkout.branch).click()
  const view = await openGitTab(handle)
  // The first status is read once the watch has started: the clocks below time a change, not
  // the view starting up, which a cold CI runner can take two seconds over.
  await expect(view.getByText(prepared(checkout.branch)[0], { exact: true }).first()).toBeAttached()
  return view
}

/** Writes an untracked file until the tab lists it: only the folder watch sees it. */
async function folderFenceUntilListed(view: ExtensionView, checkout: Checkout): Promise<void> {
  const fence = `${checkout.branch}-folder-fence.txt`
  await writeFenceUntilReported(
    (look) => writeFile(checkout.path, fence, `fence ${look}\n`),
    async () => (await view.getByText(fence, { exact: true }).count()) > 0
  )
}

/** Stages a path through the index alone, writing no file in the checkout, until Staged lists it:
 * only the watch on git's index sees it. git rewrites the index on every update-index. A linked
 * worktree keeps its index in the main checkout's git directory, outside the folder watch. */
async function indexFenceUntilStaged(
  view: ExtensionView,
  checkout: Checkout,
  step: string
): Promise<void> {
  const emptyBlob = git(checkout.path, 'hash-object', '-w', '/dev/null')
  const fence = `${checkout.branch}-index-fence-${step}.txt`
  await writeFenceUntilReported(
    () =>
      git(checkout.path, 'update-index', '--add', '--cacheinfo', `100644,${emptyBlob},${fence}`),
    async () => (await stagedGroup(view).getByText(fence, { exact: true }).count()) > 0
  )
}

async function aSavedFileAppears(checkout: Checkout): Promise<void> {
  const view = await gitTabOf(checkout)
  const saved = `${checkout.branch}-saved-outside.txt`
  await folderFenceUntilListed(view, checkout)
  writeFile(checkout.path, saved, 'saved\n')
  await expect(view.getByText(saved, { exact: true }).first()).toBeAttached()
}

async function gitAddMovesAFileToStaged(checkout: Checkout): Promise<void> {
  const view = await gitTabOf(checkout)
  const added = prepared(checkout.branch)[0]
  await expect(stagedGroup(view).getByText(added, { exact: true })).not.toBeAttached()
  await indexFenceUntilStaged(view, checkout, 'add')
  git(checkout.path, 'add', added)
  await expect(stagedGroup(view).getByText(added, { exact: true })).toBeAttached()
}

async function gitCommitEmptiesStaged(checkout: Checkout): Promise<void> {
  const view = await gitTabOf(checkout)
  await indexFenceUntilStaged(view, checkout, 'commit')
  git(checkout.path, 'commit', '--quiet', '-m', 'committed outside')
  await expect(stagedGroup(view)).toHaveAccessibleName('Staged (0)')
}

test('the Git tab follows a file saved, staged and committed outside the app', async () => {
  const checkouts: Array<[Checkout, string]> = [
    [own, 'a repository’s own checkout'],
    [linked, 'a linked worktree, whose index is outside it'],
  ]
  for (const [checkout, where] of checkouts) {
    await test.step(`a file saved outside the app appears in the list, on ${where}`, () =>
      aSavedFileAppears(checkout))
    await test.step(`git add in a terminal moves a file to Staged, on ${where}`, () =>
      gitAddMovesAFileToStaged(checkout))
    await test.step(`git commit in a terminal empties Staged, on ${where}`, () =>
      gitCommitEmptiesStaged(checkout))
  }
})
