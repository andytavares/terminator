import { test, expect } from '@playwright/test'
import { existsSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, launchApp, type AppHandle } from './helpers'
import { misalignedOn } from './control-alignment'
import {
  git,
  gitView,
  makeRepoWithRemote,
  openCodeReviews,
  openRepo,
  pushBranchToOrigin,
} from './git-harness'
import { popoutPage, type ExtensionView } from './extension-page'
import { startGithubStub, type GithubStub } from './github-stub'

/** The Reviews dashboard and the review agent, against the stub GitHub. The dashboard runs
 * first, while no workspace has the repository, so it offers to clone it. The stub ACP agent
 * (fixtures/acp-stub-agent.mjs) keeps a turn open until E2E_AGENT_REPLY holds its reply. */

let handle: AppHandle
let stub: GithubStub
let repo: string
let bare: string
let replyDir: string
let cloneFolder: string

const REPLY = {
  summary: 'One real problem in subtract.',
  findings: [
    {
      severity: 'must-fix',
      path: 'src/math.ts',
      startLine: 5,
      endLine: 6,
      side: 'RIGHT',
      title: 'subtract swaps its operands',
      body: 'It returns `b - a`.',
      suggestedCode: null,
    },
  ],
  walkthrough: [],
}

test.beforeAll(async () => {
  ;({ repo, bare } = makeRepoWithRemote('terminator-e2e-agent'))
  pushBranchToOrigin(repo, 'feat/subtract', {
    'src/math.ts':
      'export function add(a: number, b: number) {\n  return a + b\n}\n\nexport function subtract(a: number, b: number) {\n  return b - a\n}\n',
  })
  stub = await startGithubStub({ bareRepo: bare })
  stub.openPullRequest({ title: 'Add subtract', headRefName: 'feat/subtract' })
  replyDir = mkdtempSync(join(tmpdir(), 'terminator-e2e-agent-reply-'))
  cloneFolder = mkdtempSync(join(tmpdir(), 'terminator-e2e-clones-'))
  handle = await launchApp(undefined, {
    ...stub.env,
    E2E_AGENT_REPLY: join(replyDir, 'reply.json'),
  })
})

test.afterAll(async () => {
  await closeApp(handle)
  await stub?.shutDown()
  for (const dir of [repo, `${repo}-link`, bare, replyDir, cloneFolder]) {
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

/** A flow's steps, run in order, each titled with the behaviour it checks. */
type Steps = Array<[title: string, run: () => Promise<void>]>

async function runSteps(steps: Steps): Promise<void> {
  for (const [title, run] of steps) await test.step(title, run)
}

// The Reviews dashboard.

/** The Reviews dashboard tab. A click on the band re-opens the tab when the click before
 * left it open and did not touch the tabs: the band reads it as chrome and toggles it off. */
async function openDashboard(): Promise<ExtensionView> {
  const open = handle.page.getByRole('button', { name: 'Reviews', exact: true })
  await open.click()
  return gitView(handle, 'reviews').catch(async () => {
    await open.click()
    return gitView(handle, 'reviews')
  })
}

async function choosingRepositoriesNarrowsTheQuery(): Promise<void> {
  const view = await openDashboard()
  await expect(view.getByRole('button', { name: 'Refresh' })).toBeVisible()
  const misaligned = await misalignedOn(view, 'Reviews')
  await view.getByRole('button', { name: 'All repositories, choose repositories' }).click()
  const picker = view.getByRole('dialog', { name: 'Repositories for Reviews' })
  // The check reads the page once; before the picker is drawn it would inspect nothing and pass.
  await expect(picker.getByRole('searchbox', { name: 'Search repositories' })).toBeVisible()
  misaligned.push(...(await misalignedOn(view, 'Reviews: repository picker')))
  expect(misaligned).toEqual([])
  await picker.getByRole('checkbox', { name: 'acme/widgets' }).check()
  await expect(picker.getByRole('checkbox', { name: 'acme/gadgets' })).not.toBeChecked()
  await picker.getByRole('button', { name: 'Save' }).click()

  await expect(
    view.getByRole('button', { name: '1 repository, choose repositories' })
  ).toBeVisible()
  await view.getByRole('button', { name: 'Refresh' }).click()
  await expect
    .poll(() => stub.calls.at(-1)?.args.find((arg) => arg.startsWith('query=')) ?? '')
    .toContain('repo:acme/widgets')
}

async function cloneAndReviewOpensThePullRequest(): Promise<void> {
  // Settings → Git Integration → "Clone folder for reviews", through the channel the field writes.
  await handle.page.evaluate(
    (folder) =>
      window.electronAPI.extension.updateSetting(
        'terminator.git-integration.review.cloneFolder',
        folder
      ),
    cloneFolder
  )
  const view = await openDashboard()
  const row = view.locator('.rd-row').filter({ hasText: 'Add subtract' })
  await row.getByRole('button', { name: 'Clone and review' }).click()

  const review = await popoutPage(handle, 'view=pr-review')
  await expect(review.getByRole('heading', { level: 1 })).toContainText('Add subtract')
  const clone = join(cloneFolder, 'widgets')
  expect(existsSync(join(clone, '.git'))).toBe(true)
  expect(git(clone, 'log', '-1', '--format=%s', 'origin/main')).toBe('initial')
  await review.close()
}

test('the Reviews dashboard is narrowed to a repository, and a pull request in it is cloned and reviewed', async () => {
  await runSteps([
    [
      'choosing repositories narrows what the dashboard asks GitHub for',
      choosingRepositoriesNarrowsTheQuery,
    ],
    [
      'Clone and review clones the repository and opens the pull request',
      cloneAndReviewOpensThePullRequest,
    ],
  ])
})

// The review agent, on a workspace opened through a symlink, as macOS's temporary folders are
// (/var -> /private/var): the workspace names the link, git's top level is the real path.

async function openAgentWorkspace(): Promise<void> {
  symlinkSync(repo, `${repo}-link`)
  await openRepo(handle, 'Agent Review', `${repo}-link`)
}

async function askReviewAgent(): Promise<ExtensionView> {
  const view = await openCodeReviews(handle, 'Agent Review')
  const queueOrReview = view.locator('.rd-row, [aria-label="Close review"]').first()
  await expect(queueOrReview).toBeVisible()
  if (await view.locator('.rd-row').first().isVisible()) {
    await view.locator('.rd-row').filter({ hasText: 'Add subtract' }).click()
    await view
      .getByRole('region', { name: 'Decision bar' })
      .getByRole('button', { name: /^(Start|Continue|Resume) review/ })
      .click()
  }
  await view.getByRole('button', { name: 'Ask agent about this PR' }).click()
  return view
}

const panel = (view: Pick<ExtensionView, 'getByRole'>) =>
  view.getByRole('complementary', { name: 'Notes' })

/** Starts a review from Run in the decision bar's Ask agent form, which Ask agent opens. */
async function startReview(view: ExtensionView): Promise<void> {
  await view.getByRole('group', { name: 'Ask agent' }).getByRole('button', { name: 'Run' }).click()
}

async function runReview(view: ExtensionView): Promise<void> {
  await startReview(view)
  await expect(panel(view)).toContainText('Reviewing')
}

async function aRunningReviewIsCancelled(): Promise<void> {
  const view = await askReviewAgent()
  await runReview(view)
  await panel(view).getByRole('button', { name: 'Cancel' }).click()
  await expect(panel(view)).not.toContainText('Reviewing')
}

/** A finding's follow-up continues the review's conversation in an agent tab of the project. */
async function aFindingsFollowUpContinuesInAnAgentTab(): Promise<void> {
  const view = await aFinishedReviewListsItsFinding()
  await panel(view).getByRole('button', { name: 'Ask follow-up' }).click()
  await handle.page.locator('.branch-row').first().click()
  const tab = handle.page.locator('.tab-bar__tab').filter({ hasText: 'Review #1' })
  await expect(tab).toBeVisible()
  await tab.click()
  await expect(handle.page.getByRole('log', { name: 'Agent transcript' })).toBeVisible()
}

/** Hands the stub agent its reply. The rename puts the whole file in place at once, so the
 * stub never reads it half written. */
function answerTheRunningReview(): void {
  const draft = join(replyDir, 'reply.json.draft')
  writeFileSync(draft, JSON.stringify(REPLY))
  renameSync(draft, join(replyDir, 'reply.json'))
}

/** A new run that finishes only after the panel shows it running, so the finding it lists
 * is this run's and never one left by an earlier step. */
async function aFinishedReviewListsItsFinding(): Promise<ExtensionView> {
  rmSync(join(replyDir, 'reply.json'), { force: true })
  const view = await askReviewAgent()
  await runReview(view)
  answerTheRunningReview()
  await expect(panel(view)).not.toContainText('Reviewing')
  await expect(panel(view)).toContainText('1 findings')
  await expect(panel(view)).toContainText('subtract swaps its operands')
  return view
}

async function aDismissedFindingStaysDismissed(): Promise<void> {
  const view = await aFinishedReviewListsItsFinding()
  await panel(view).getByRole('button', { name: 'Dismiss' }).click()
  await expect(panel(view)).toContainText('0 findings')

  await view.getByRole('button', { name: 'Close review' }).click()
  await askReviewAgent()
  // The summary shows the finished run has loaded, so its count is the stored one.
  await expect(panel(view)).toContainText(REPLY.summary)
  await expect(panel(view)).toContainText('0 findings')
  await expect(panel(view)).not.toContainText('subtract swaps its operands')
}

test('the review agent runs on a pull request, keeps a dismissed finding dismissed, and continues in an agent tab', async () => {
  await openAgentWorkspace()
  await runSteps([
    ['a running review can be cancelled', aRunningReviewIsCancelled],
    [
      'a finished review lists its finding, whose follow-up continues in an agent tab',
      aFindingsFollowUpContinuesInAnAgentTab,
    ],
    ['a dismissed finding stays dismissed', aDismissedFindingStaysDismissed],
  ])
})
