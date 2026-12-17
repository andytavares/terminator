import { expect, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { extensionPage, type ExtensionView } from './extension-page'
import { git } from './foundry-harness'
import { createWorkspace, workspaceRow, type AppHandle } from './helpers'

// Git Integration specs' setup: a repository whose remote is a local bare one (which the stub
// GitHub serves pull requests from), and each view, a frame in the main window, as a view to drive.

export { git }

export interface RepoWithRemote {
  /** The working checkout the app opens. */
  repo: string
  /** Its `origin`, a bare repository. */
  bare: string
}

/** A checkout on `main` with one commit, pushed to a bare `origin`. */
export function makeRepoWithRemote(prefix: string): RepoWithRemote {
  const bare = mkdtempSync(join(tmpdir(), `${prefix}-origin-`))
  const repo = mkdtempSync(join(tmpdir(), `${prefix}-`))
  git(bare, 'init', '--bare', '-b', 'main')
  git(repo, 'init', '-b', 'main')
  git(repo, 'config', 'user.email', 'e2e@example.com')
  git(repo, 'config', 'user.name', 'E2E')
  git(repo, 'remote', 'add', 'origin', bare)
  writeFile(repo, 'README.md', '# widgets\n')
  writeFile(repo, 'src/math.ts', 'export function add(a: number, b: number) {\n  return a + b\n}\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-m', 'initial')
  git(repo, 'push', '--quiet', '-u', 'origin', 'main')
  return { repo, bare }
}

export function writeFile(repo: string, path: string, content: string): void {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), content)
}

/** Commits `files` on a new branch off main and pushes it; the checkout goes back to main. */
export function pushBranchToOrigin(
  repo: string,
  branch: string,
  files: Record<string, string>
): void {
  git(repo, 'checkout', '--quiet', '-b', branch, 'main')
  for (const [path, content] of Object.entries(files)) writeFile(repo, path, content)
  git(repo, 'add', '-A')
  git(repo, 'commit', '--quiet', '-m', `${branch}: change ${Object.keys(files).join(', ')}`)
  git(repo, 'push', '--quiet', 'origin', branch)
  git(repo, 'checkout', '--quiet', 'main')
}

/** Writes a workspace for `folderPath` into the profile's workspace store before the app starts,
 *  so a spec needs no New repo click while the window is still settling. */
export function seedWorkspace(userDataDir: string, name: string, folderPath: string): void {
  const at = '2026-10-01T09:00:00.000Z'
  const workspace = { id: `seeded-${name}`, name, folderPath, color: '#6366f1', tags: [] }
  const store = { workspaces: [{ ...workspace, createdAt: at, updatedAt: at }], projects: [] }
  mkdirSync(userDataDir, { recursive: true })
  writeFileSync(join(userDataDir, 'workspaces.json'), JSON.stringify(store))
}

/** Opens `repo` as a workspace and selects its branch, so its project tabs exist. */
export async function openRepo(handle: AppHandle, name: string, repo: string): Promise<void> {
  await createWorkspace(handle.page, name, repo)
  await handle.page.locator('.branch-row').first().click()
  await expect(projectTab(handle.page, 'Git')).toBeVisible()
}

export function projectTab(page: Page, label: string) {
  return page.getByRole('radiogroup', { name: 'Branch view' }).getByRole('radio', { name: label })
}

/** The Git Integration frame showing `view`, once loaded, as a view to drive. */
export async function gitView(handle: AppHandle, view: string): Promise<ExtensionView> {
  return extensionPage(handle, `terminator.git-integration/dist/index.html?view=${view}`)
}

/** Opens the repository's Code Reviews tab from its sidebar header and returns its view.
 * The header button toggles: a click while this repository's tab is the one showing closes it.
 * Its `aria-pressed` is the app's own state and flips with the click, so it says whether the
 * first click opened the tab or closed it, with no wait for the panel to mount. */
export async function openCodeReviews(
  handle: AppHandle,
  workspace: string
): Promise<ExtensionView> {
  const header = workspaceRow(handle.page, workspace)
  const codeReviews = header.getByRole('button', { name: 'Git' })
  await header.hover()
  await codeReviews.click()
  if ((await codeReviews.getAttribute('aria-pressed')) !== 'true') {
    await header.hover()
    await codeReviews.click()
  }
  await expect(codeReviews).toHaveAttribute('aria-pressed', 'true')
  const view = await gitView(handle, 'code-reviews')
  // The queue or an open pull request: the tab reloads fresh on a re-open, so a
  // PR the test before left open shows again only from its queue row.
  await expect(view.locator('.rd-row, [aria-label="Close review"]').first()).toBeVisible()
  return view
}

/** Clicks the project's Git tab and returns its view. */
export async function openGitTab(handle: AppHandle): Promise<ExtensionView> {
  await projectTab(handle.page, 'Git').click()
  return gitView(handle, 'project')
}
