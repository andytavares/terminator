import { test, expect } from '@playwright/test'
import { rmSync } from 'node:fs'
import { closeApp, launchApp, type AppHandle } from './helpers'
import type { ExtensionView } from './extension-page'
import { misalignedOn } from './control-alignment'
import { makeRepoWithRemote, openCodeReviews, openRepo, pushBranchToOrigin } from './git-harness'
import { startGithubStub, type GithubStub } from './github-stub'
import { runSteps } from './run-steps'

/** A pull request's diff, fetched from the stub GitHub through the main process, drawn on the
 * review screen with its controls lined up. The review's steps have unit tests under
 * extensions/git-integration/tests/unit. */

let handle: AppHandle
let stub: GithubStub
let repo: string
let bare: string

/** 15 new files of 61 lines in 5 folders: 915 changed lines, the chapters band. Every file is the
 *  same settings object with other numbers, so all but the first fold as the same change. The
 *  first folder is deep, so its chapter name is a path longer than the chapter rail. */
function folderOf(pkg: number): string {
  return pkg === 1 ? 'python/klaviyo/step_service/settings_store/pkg1' : `pkg${pkg}`
}

function largePrFiles(): Record<string, string> {
  const files: Record<string, string> = {}
  for (let pkg = 1; pkg <= 5; pkg++) {
    for (let n = 1; n <= 3; n++) {
      const keys = Array.from({ length: 59 }, (_, i) => `  key${i}: ${pkg * 100 + n * 10 + i},`)
      files[`${folderOf(pkg)}/settings${n}.ts`] = [
        'export const settings = {',
        ...keys,
        '}',
        '',
      ].join('\n')
    }
  }
  return files
}

/** Opens the pull request from the queue, then presses the overview's own Start review. The
 *  queue's rows say "Continue review" too, and stay on screen while the clicked pull request loads,
 *  so the overview's heading shows which pull request the bar belongs to. */
async function startReview(view: ExtensionView, title: string): Promise<void> {
  await view.locator('.rd-row').filter({ hasText: title }).click()
  await expect(view.getByRole('heading', { level: 1 })).toContainText(title)
  const bar = view.getByRole('region', { name: 'Decision bar' })
  await bar.getByRole('button', { name: /^(Start|Continue|Resume) review/ }).click()
}

test.beforeAll(async () => {
  ;({ repo, bare } = makeRepoWithRemote('terminator-e2e-review'))
  pushBranchToOrigin(repo, 'feat/subtract', {
    'src/math.ts': 'export function subtract(a: number, b: number) {\n  return a - b\n}\n',
  })
  stub = await startGithubStub({ bareRepo: bare })
  stub.openPullRequest({ title: 'Add subtract', headRefName: 'feat/subtract' })
  pushBranchToOrigin(repo, 'feat/settings', largePrFiles())
  stub.openPullRequest({ title: 'Add settings', headRefName: 'feat/settings' })
  handle = await launchApp(undefined, stub.env)
  await openRepo(handle, 'Review Diff', repo)
})

test.afterAll(async () => {
  await closeApp(handle)
  await stub?.shutDown()
  for (const dir of [repo, bare]) if (dir) rmSync(dir, { recursive: true, force: true })
})

test("a pull request's diff is drawn on the review screen and takes a draft comment", async () => {
  await runSteps([
    [
      "a pull request's diff is drawn on the review screen with its controls lined up",
      aSmallDiffIsDrawnLinedUp,
    ],
    [
      'a pull request over 800 lines shows one chapter at a time and folds repeated changes',
      aLargeDiffShowsOneChapterAtATime,
    ],
    [
      "a chapter's long path name ends in an ellipsis inside the fixed-width rail",
      aLongChapterNameEndsInAnEllipsis,
    ],
    [
      "a click on a line's + opens your draft there, with both agent actions beside Save draft",
      aClickOnPlusOpensADraft,
    ],
    [
      'a drag down the + gutter opens your draft on the dragged lines',
      aDragDownTheGutterOpensADraft,
    ],
  ])
})

async function aSmallDiffIsDrawnLinedUp(): Promise<void> {
  const view = await openCodeReviews(handle, 'Review Diff')
  await startReview(view, 'Add subtract')
  // A three-line pull request is the page band: every file is on the page, with no chapter rail.
  await expect(view.locator('[data-review-path="src/math.ts"]')).toContainText('return a - b')
  await expect(view.getByRole('navigation', { name: 'PR chapters' })).toHaveCount(0)
  await expect.poll(() => misalignedOn(view, 'Review screen')).toEqual([])
}

async function aLargeDiffShowsOneChapterAtATime(): Promise<void> {
  const view = await openCodeReviews(handle, 'Review Diff')
  await startReview(view, 'Add settings')
  const rail = view.getByRole('navigation', { name: 'PR chapters' })
  await expect(rail.getByRole('button')).toHaveCount(5)
  await expect(view.getByRole('group', { name: 'Folded hunk' }).first()).toContainText(
    'Same change as'
  )
  await expect(view.getByRole('button', { name: 'Done, next chapter' })).toBeVisible()
}

async function aLongChapterNameEndsInAnEllipsis(): Promise<void> {
  // Under 1100px the review view folds the chapter rail to a strip with no names.
  await handle.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1600, 800)
  )
  const view = await openCodeReviews(handle, 'Review Diff')
  await startReview(view, 'Add settings')
  const rail = view.getByRole('navigation', { name: 'PR chapters' })
  const name = rail.getByRole('button', { name: /^python\/klaviyo/ }).locator('.chapter-nav-name')
  await expect(name).toBeVisible()
  await expect
    .poll(() =>
      name.evaluate((el) => {
        const nameBox = el.getBoundingClientRect()
        const railBox = el.closest('nav')!.getBoundingClientRect()
        return {
          overflow: getComputedStyle(el).textOverflow,
          inside: nameBox.right <= railBox.right,
        }
      })
    )
    .toEqual({ overflow: 'ellipsis', inside: true })
  await handle.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1280, 800)
  )
}

async function aClickOnPlusOpensADraft(): Promise<void> {
  const view = await openCodeReviews(handle, 'Review Diff')
  await startReview(view, 'Add subtract')
  const file = view.locator('[data-review-path="src/math.ts"]')
  const row = file.locator('tr[data-new-line="2"]')
  await row.hover()
  await row.getByRole('button', { name: 'Add comment' }).click()
  const draft = view.getByTestId('composer')
  await expect(draft).toContainText('line 2')
  await expect(draft.getByRole('button', { name: 'Ask agent instead' })).toBeVisible()
  await expect(draft.getByRole('button', { name: 'Explain' })).toBeVisible()
  await expect(draft.getByRole('button', { name: /^Save draft/ })).toBeVisible()
  await draft.getByRole('button', { name: 'Cancel' }).click()
  await expect(draft).toHaveCount(0)
}

async function aDragDownTheGutterOpensADraft(): Promise<void> {
  const view = await openCodeReviews(handle, 'Review Diff')
  await startReview(view, 'Add subtract')
  const file = view.locator('[data-review-path="src/math.ts"]')
  const first = file.locator('tr[data-new-line="1"]')
  await first.hover()
  await first.getByRole('button', { name: 'Add comment' }).hover()
  await view.mouse.down()
  await file.locator('tr[data-new-line="3"]').hover()
  await view.mouse.up()
  const draft = view.getByTestId('composer')
  await expect(draft).toContainText('lines 1–3')
  await draft.hover()
  const plus = (line: number) =>
    file.locator(`tr[data-new-line="${line}"]`).getByRole('button', { name: 'Add comment' })
  await expect(plus(1)).toHaveCSS('opacity', '1')
  await expect(plus(2)).toHaveCSS('opacity', '0')
  await expect(plus(3)).toHaveCSS('opacity', '0')
  await draft.getByRole('button', { name: 'Cancel' }).click()
}
