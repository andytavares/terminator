import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import {
  launchApp,
  closeApp,
  createWorkspace,
  e2eTempDir,
  projectGroup,
  openSettingsSection,
  closeSettingsPanel,
} from './helpers'
import type { AppHandle } from './helpers'
import { describeAndLearnId, openHome, reportConversation } from './session-views'
import { gitView } from './git-harness'

// Reported: the Inbox stayed blank with three terminals open, and opening one more changed
// nothing. Their branches had been dismissed on Home earlier, and a dismissal hid every
// session started on the branch afterwards.

/** A repository with one commit on main, so its work key is `<folder>#main`. */
function gitFolder(): string {
  const folder = e2eTempDir('inbox-')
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

const inboxCards = (page: Page) => page.getByRole('list', { name: 'Inbox' }).getByRole('listitem')
const terminalTabs = (page: Page) => page.locator('.tab-bar__tab--session')

async function showInbox(page: Page): Promise<void> {
  await openSettingsSection(page, 'Appearance & Terminal')
  await page.locator('#sidebar-mode').selectOption('inbox')
  await closeSettingsPanel(page)
}

let handle: AppHandle

test.beforeEach(async () => {
  handle = await launchApp()
})

test.afterEach(async () => {
  await closeApp(handle)
})

test('a terminal opened on a dismissed branch shows in the Inbox', { tag: '@mac' }, async () => {
  const { page } = handle
  await createWorkspace(page, 'quicknote', gitFolder())
  await projectGroup(page, 'main').click()
  await expect(terminalTabs(page)).toHaveCount(1)
  await openHome(page)
  await page.getByRole('button', { name: 'Work actions' }).first().click()
  await page.locator('.ctx-menu__item', { hasText: 'Settle' }).click()
  await projectGroup(page, 'main').click()
  await page.locator('.tab-bar__new-tab').click()
  await expect(terminalTabs(page)).toHaveCount(2)
  await showInbox(page)
  await expect(inboxCards(page)).toHaveCount(1)
  await expect(inboxCards(page)).toContainText('main')
})

/** Opens an agent tab on the repo's own checkout through Start work. Home's task list is never
 * used, so nothing here depends on whether a terminal is printing or idle. */
async function openAgentTab(page: Page): Promise<void> {
  // The button, not Cmd+N: a key goes to the focused terminal on Linux, which keeps it.
  await openHome(page)
  await page.getByRole('button', { name: /^Start work/ }).click()
  const launcher = page.getByRole('dialog', { name: 'Start work' })
  await launcher.getByRole('tab', { name: 'Prompt' }).click()
  await launcher.getByRole('checkbox', { name: 'Use the repo folder' }).check()
  await launcher.getByLabel('What should it do?').fill('Read the attached terminal')
  await launcher.getByRole('radio', { name: /in an agent tab$/ }).click()
  await launcher.getByRole('button', { name: /^Start ↵/ }).click()
  await expect(launcher).toBeHidden()
  await expect(page.locator('.agent-composer')).toBeVisible()
}

test('an Inbox card dragged onto an agent tab attaches its terminal as context', async () => {
  const { page } = handle
  await createWorkspace(page, 'quicknote', gitFolder())
  await projectGroup(page, 'main').click()
  await expect(terminalTabs(page)).toHaveCount(1)
  await openAgentTab(page)
  await showInbox(page)
  // The card is named by its branch. Its terminal line names whichever session printed last.
  const mainCard = page.getByRole('list', { name: 'Inbox' }).getByRole('listitem', { name: 'main' })
  await mainCard.locator('.inbox-card__open').dragTo(page.locator('.agent-composer'))
  await expect(page.locator('.agent-context-chip')).toContainText('terminal output')
})

test("the Inbox's Filter menu opens the repo's Git and Foundry tabs, asking which repo under All repos", async () => {
  const { page } = handle
  await createWorkspace(page, 'quicknote', gitFolder())
  await showInbox(page)
  const controls = page.locator('.inbox__controls')
  const filter = controls.getByRole('button', { name: 'Filter' })
  await filter.click()
  await page.getByRole('menu', { name: 'Filter' }).getByRole('menuitem', { name: 'Git' }).click()
  await page
    .getByRole('menu', { name: 'Open Git for' })
    .getByRole('menuitem', { name: 'quicknote' })
    .click()
  const reviews = await gitView(handle, 'code-reviews')
  await expect(reviews.locator('body')).toBeVisible()
  await filter.click()
  await page
    .getByRole('menu', { name: 'Filter' })
    .getByRole('menuitem', { name: 'quicknote' })
    .click()
  await filter.click()
  await expect(
    page.getByRole('menuitem', { name: 'Git: quicknote' }).getByRole('img', { name: 'Open' })
  ).toBeVisible()
  await page.getByRole('menuitem', { name: 'Foundry: quicknote' }).click()
  await expect(page.locator('[data-extension-panel="terminator.foundry"]')).toBeVisible()
  await filter.click()
  await expect(
    page.getByRole('menuitem', { name: 'Git: quicknote' }).getByRole('img', { name: 'Open' })
  ).toHaveCount(0)
})

test('the Inbox search has a row of its own above the Filter and Start work buttons', async () => {
  const { page } = handle
  await createWorkspace(page, 'quicknote', gitFolder())
  await showInbox(page)
  const controls = page.locator('.inbox__controls')
  const search = controls.locator('.sidebar-search')
  const filter = controls.getByRole('button', { name: 'Filter' })

  await expect
    .poll(async () => {
      const band = await controls.evaluate((el) => {
        const style = getComputedStyle(el)
        return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      })
      return Math.round(band - (await search.boundingBox())!.width)
    })
    .toBe(0)
  const searchBox = (await search.boundingBox())!
  const filterBox = (await filter.boundingBox())!
  expect(filterBox.y).toBeGreaterThanOrEqual(searchBox.y + searchBox.height)
})

// Reported: a card for a pull request opened Home, though its agent's terminal was running. The
// agent worked in a worktree on the pull request's branch, and the terminal was filed under main.
test("a terminal whose agent works in a worktree shows on that branch's card", async () => {
  const { page } = handle
  const folder = gitFolder()
  const worktree = join(e2eTempDir('inbox-wt-'), 'pr-branch')
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'pr-branch', worktree], { cwd: folder })
  await createWorkspace(page, 'quicknote', folder)
  await projectGroup(page, 'main').click()
  await expect(terminalTabs(page)).toHaveCount(1)
  const terminal = await describeAndLearnId(page, { index: 0, text: 'agent on the pull request' })
  const transcriptPath = join(worktree, 'conv.jsonl')
  reportConversation(handle.userDataDir, terminal, { conversationId: 'conv-1', transcriptPath })
  await showInbox(page)
  const card = inboxCards(page).filter({ hasText: 'pr-branch' })
  await expect(card).toContainText('Terminal 1')
  await expect(inboxCards(page).filter({ hasText: /^main/ })).toHaveCount(0)
})
