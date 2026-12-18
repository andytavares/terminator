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
  readTerminalRowsIn,
  visibleTerminalScreen,
} from './helpers'
import type { AppHandle } from './helpers'
import {
  describeAndLearnId,
  openHome,
  openOverview,
  reportConversation,
  runInVisibleTerminal,
} from './session-views'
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
  await openSettingsSection(page, 'Interface')
  await page
    .getByRole('region', { name: 'Settings' })
    .getByRole('radiogroup', { name: 'Group work by' })
    .getByRole('radio', { name: 'State' })
    .click()
  await closeSettingsPanel(page)
}

let handle: AppHandle

test.beforeEach(async () => {
  handle = await launchApp()
})

test.afterEach(async () => {
  await closeApp(handle)
})

test('a terminal opened on a dismissed branch shows in the Inbox', async () => {
  const { page } = handle
  await createWorkspace(page, 'quicknote', gitFolder())
  await projectGroup(page, 'main').click()
  await expect(terminalTabs(page)).toHaveCount(1)
  await openHome(page)
  await page.getByRole('button', { name: 'Work actions' }).first().click()
  await page.locator('.ctx-menu__item', { hasText: 'Settle' }).click()
  // The toast comes with the settling: the new terminal below must start on a settled branch.
  await expect(page.locator('.tmui-toast__message', { hasText: 'Settled' })).toBeVisible()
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
  await launcher
    .getByLabel('Tell an agent what to do, or search your tickets and branches')
    .fill('Read the attached terminal')
  await launcher.getByRole('radio', { name: 'Claude Code', exact: true }).click()
  await launcher.getByRole('button', { name: /^Options: / }).click()
  await launcher.getByRole('checkbox', { name: 'Work in a new worktree' }).uncheck()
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
  // Hover first: the card's action row shows on hover and narrows the open area the drag starts on.
  await mainCard.hover()
  await mainCard.locator('.inbox-card__open').dragTo(page.locator('.agent-composer'))
  await expect(page.locator('.agent-context-chip')).toContainText('terminal output')
})

// The Open mark on a tab item is a unit test: on main too, any sidebar click while a repo tab shows
// closes that tab, so opening the menu again here would close Git first.
test("the Inbox's Filter menu opens the repo's Git and Foundry tabs, asking which workspace under All workspaces", async () => {
  const { page } = handle
  await createWorkspace(page, 'quicknote', gitFolder())
  await showInbox(page)
  const filter = page
    .locator('.inbox__controls')
    .getByRole('button', { name: 'Filter', exact: true })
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
  await page.getByRole('menuitem', { name: /^Foundry: quicknote/ }).click()
  await expect(page.locator('[data-extension-panel="terminator.foundry"]')).toBeVisible()
})

test('the Inbox search has a row of its own above the Filter and Start work buttons', async () => {
  const { page } = handle
  await createWorkspace(page, 'quicknote', gitFolder())
  await showInbox(page)
  const controls = page.locator('.inbox__controls')
  const search = controls.locator('.sidebar-search')
  const filter = controls.getByRole('button', { name: 'Filter', exact: true })

  // Read together, until the controls have been laid out: the search fills its row, and the
  // Filter button sits below it.
  const layout = async () => {
    const band = await controls.evaluate((el) => {
      const style = getComputedStyle(el)
      return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    })
    const searchBox = await search.boundingBox()
    const filterBox = await filter.boundingBox()
    // A box that is not there yet reads as NaN, which no comparison below accepts.
    return {
      searchFillsTheRow: Math.round(band - (searchBox?.width ?? NaN)) === 0,
      filterIsBelow: (filterBox?.y ?? NaN) >= (searchBox?.y ?? NaN) + (searchBox?.height ?? NaN),
    }
  }
  await expect.poll(layout).toEqual({ searchFillsTheRow: true, filterIsBelow: true })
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

// The design asks for this end to end: a task across three repos whose second lane asks. The
// card names that lane, its 1 key answers in that terminal, and the card leaves Needs you.
// ❯ is typed as its UTF-8 bytes in octal: a shell with no UTF-8 locale (as on CI) reads it then.
const QUESTION =
  "clear; printf ' Do you want to create BoardScreen.tsx?\\n \\342\\235\\257 1. Yes\\n   2. Yes, and allow edits this session\\n   3. No\\n'"
const TASK = 'Rate limits across services'
const LANE_REPOS = ['terminator', 'api-gateway', 'web-console']

async function startTaskAcrossRepos(page: Page): Promise<void> {
  await openHome(page)
  await page.getByRole('button', { name: /^Start work/ }).click()
  const launcher = page.getByRole('dialog', { name: 'Start work' })
  await launcher.getByRole('button', { name: 'Reach: One workspace' }).click()
  await launcher.getByRole('textbox', { name: 'Task title' }).fill(TASK)
  await launcher.getByRole('textbox', { name: 'Branch in every workspace' }).fill('rate-limits')
  await launcher.getByRole('radio', { name: 'Terminal', exact: true }).click()
  await launcher.getByRole('button', { name: 'Start in 3 workspaces' }).click()
  await expect(launcher).toBeHidden()
}

async function askInLane(page: Page, repo: string): Promise<void> {
  const lanes = page.getByRole('group', { name: `Lanes of ${TASK}` })
  // The lanes start one after another, each revealing its own terminal; a click before the last
  // one is on screen is undone by its reveal.
  await expect(lanes.getByRole('button', { name: LANE_REPOS.at(-1), pressed: true })).toBeVisible()
  const lane = lanes.getByRole('button', { name: repo })
  await expect(lane).toBeEnabled()
  await lane.click()
  await expect(lanes.getByRole('button', { name: repo, pressed: true })).toBeVisible()
  await runInVisibleTerminal(page, QUESTION)
}

test('an ask card names the lane that asks, and its number key answers in that terminal', async () => {
  const { page } = handle
  for (const repo of LANE_REPOS) await createWorkspace(page, repo, gitFolder())
  await startTaskAcrossRepos(page)
  await askInLane(page, 'api-gateway')
  await openHome(page)
  await expect(page.getByRole('region', { name: 'Needs you' })).toContainText('BoardScreen.tsx')
  // On Home the Inbox's ask cards leave answering to Home's Needs you, so the key works only away.
  await openOverview(page)
  await showInbox(page)
  const card = page.locator('.inbox-ask', { hasText: 'Do you want to create BoardScreen.tsx?' })
  await expect(card).toContainText('api-gateway · rate-limits')
  const open = card.locator('.inbox-card__open')
  await open.focus()
  await expect(open).toBeFocused()
  await page.keyboard.press('1')
  await expect(page.locator('.inbox-ask')).toHaveCount(0)
  // The question stays on screen, so an ask may be guessed again; its card names the task only in
  // its accessible name.
  await page
    .getByRole('list', { name: 'Inbox' })
    .getByRole('listitem', { name: TASK })
    .locator('.inbox-card__open')
    .click()
  await expect(
    page
      .getByRole('group', { name: `Lanes of ${TASK}` })
      .getByRole('button', { name: 'api-gateway', pressed: true })
  ).toBeVisible()
  await expect
    .poll(async () => (await readTerminalRowsIn(visibleTerminalScreen(page))).join('\n'))
    .toMatch(/\$ 1\s*$/m)
})

test('the Inbox adds, renames and removes a workspace', async () => {
  const { page } = handle
  await showInbox(page)
  const emptyLine = page.getByText('No workspaces yet. Add a folder to start work in it.')
  await expect(emptyLine).toBeVisible()
  await page
    .getByRole('complementary', { name: 'Sidebar' })
    .getByRole('button', { name: 'Add workspace' })
    .click()
  await page.getByPlaceholder('My Workspace').fill('quicknote')
  await page.getByPlaceholder('/path/to/folder').fill(gitFolder())
  await page.click('.tmui-dialog__actions .tmui-button--primary')
  await expect(page.getByRole('dialog')).toBeHidden()
  const foldToggle = page.getByRole('button', { name: /^Workspaces/ })
  await foldToggle.click()
  await expect(foldToggle).toHaveAttribute('aria-expanded', 'true')
  const workspaces = page.getByRole('list', { name: 'Workspaces' })
  await expect(workspaces.getByRole('listitem', { name: 'quicknote' })).toBeVisible()
  await page.getByRole('button', { name: 'Actions for quicknote' }).click()
  await page.getByRole('menuitem', { name: 'Edit workspace' }).click()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('notes')
  await page.click('.tmui-dialog__actions .tmui-button--primary')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(workspaces.getByRole('listitem', { name: 'notes' })).toBeVisible()
  await page.getByRole('button', { name: 'Actions for notes' }).click()
  await page.getByRole('menuitem', { name: 'Remove workspace' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(emptyLine).toBeVisible()
})

test('New chat at the top of the Inbox opens a new chat in one click', async () => {
  const { page } = handle
  await showInbox(page)
  await page.locator('.inbox__controls').getByRole('button', { name: 'New chat' }).click()
  await expect(page.getByRole('heading', { name: 'What do you want to work on?' })).toBeVisible()
})

test('New chat at the top of the tree sidebar opens a new chat in one click', async () => {
  const { page } = handle
  await page.locator('.sidebar-header').getByRole('button', { name: 'New chat' }).click()
  await expect(page.getByRole('heading', { name: 'What do you want to work on?' })).toBeVisible()
})
