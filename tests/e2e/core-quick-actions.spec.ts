import { test, expect, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  AppHandle,
  addAndSelectProject,
  closeApp,
  closeSettingsPanel,
  createWorkspace,
  e2eTempDir,
  launchApp,
  openSettingsSection,
  projectGroup,
  runQuickActionFromPanel,
  readTerminalRows,
} from './helpers'
import { allowCredentialsWithoutKeychain, recordShellOpens, shellOpens } from './main-stubs'
import { runInVisibleTerminal } from './session-views'
import { startTrackerStub, type TrackerStub } from './tracker-stub'
import type { LinearState } from './tracker-stub-linear'

// Every core Quick Action the rest of the suite never runs, run the way an
// operator finds one: ⌘P, `/`, its name, its row. Each step asserts what the
// action changes on screen, or what it handed the OS.

const sessionTabs = (page: Page) => page.locator('.tab-bar__tab--session')
const activeTab = (page: Page) => page.locator('.tab-bar__tab--session.tab-bar__tab--active')

/** The text on the open terminals' screens. */
async function screenText(page: Page): Promise<string> {
  return (await readTerminalRows(page)).join('\n')
}

async function activeWorkspaceName(page: Page): Promise<string> {
  await openSettingsSection(page, 'This workspace')
  const heading = page.locator('.settings-section__title').first()
  await expect(heading).toHaveText(/^Settings for: /)
  const title = (await heading.textContent()) ?? ''
  await closeSettingsPanel(page)
  return title.replace('Settings for: ', '')
}

// ---------------------------------------------------------------------------
// Terminal actions.
// ---------------------------------------------------------------------------

async function splitDownStacksPane(page: Page): Promise<void> {
  await expect(page.locator('.terminal-pane .xterm')).toHaveCount(1)
  await runQuickActionFromPanel(page, 'Split down')
  const panes = page.locator('.terminal-pane .xterm')
  await expect(panes).toHaveCount(2)
  // The panes are fitted to their new boxes after the split, so wait for them to be stacked.
  const stacked = async (): Promise<boolean> => {
    const [top, bottom] = [await panes.nth(0).boundingBox(), await panes.nth(1).boundingBox()]
    return (
      top !== null &&
      bottom !== null &&
      bottom.y > top.y + top.height - 2 &&
      Math.abs(bottom.x - top.x) < 2
    )
  }
  await expect.poll(stacked, { message: 'the second pane is not under the first' }).toBe(true)
}

async function closePaneKeepsOther(page: Page): Promise<void> {
  await runQuickActionFromPanel(page, 'Close pane')
  await expect(page.locator('.terminal-pane .xterm')).toHaveCount(1)
}

async function clearWipesTerminal(page: Page): Promise<void> {
  await runInVisibleTerminal(page, 'echo qa-clear-marker')
  await expect.poll(() => screenText(page)).toContain('qa-clear-marker')
  await runQuickActionFromPanel(page, 'Clear')
  await expect.poll(() => screenText(page)).not.toContain('qa-clear-marker')
}

async function terminalActions(page: Page): Promise<void> {
  await test.step('Split down stacks a second pane under the focused one', () =>
    splitDownStacksPane(page))
  await test.step('Close pane closes the focused pane and keeps the other', () =>
    closePaneKeepsOther(page))
  await test.step('Clear wipes the focused terminal', () => clearWipesTerminal(page))
}

// ---------------------------------------------------------------------------
// Session actions.
// ---------------------------------------------------------------------------

async function previousTabMovesLeft(page: Page): Promise<void> {
  await runQuickActionFromPanel(page, 'New tab')
  await expect(sessionTabs(page)).toHaveCount(2)
  await expect(sessionTabs(page).last()).toHaveClass(/tab-bar__tab--active/)
  await runQuickActionFromPanel(page, 'Previous tab')
  await expect(sessionTabs(page).first()).toHaveClass(/tab-bar__tab--active/)
}

async function recentSessionSwitches(page: Page): Promise<void> {
  await runQuickActionFromPanel(page, 'Next recent session')
  await expect(sessionTabs(page).last()).toHaveClass(/tab-bar__tab--active/)
  await runQuickActionFromPanel(page, 'Previous recent session')
  await expect(sessionTabs(page).first()).toHaveClass(/tab-bar__tab--active/)
}

async function nextWaitingRevealsRungSession(page: Page): Promise<void> {
  const gateDir = e2eTempDir('qa-gate-')
  let gateCount = 0
  const [first, last] = [sessionTabs(page).first(), sessionTabs(page).last()]
  for (const [from, to] of [
    [first, last],
    [last, first],
  ] as const) {
    await to.click()
    // The terminal rings once the spec lets it, after the spec has left it.
    const gate = join(gateDir, `ring-${gateCount++}`)
    await runInVisibleTerminal(page, `until test -e '${gate}'; do sleep 0.1; done; printf '\\a'`)
    await from.click()
    await expect(from).toHaveClass(/tab-bar__tab--active/)
    writeFileSync(gate, '')
    await expect(to.locator('.tab-bar__state[aria-label="Needs you"]')).toBeVisible()
    await runQuickActionFromPanel(page, 'Next that needs you')
    await expect(to).toHaveClass(/tab-bar__tab--active/)
  }
}

async function editSessionNoteShowsOnTab(page: Page): Promise<void> {
  await runQuickActionFromPanel(page, 'Edit session note')
  const note = page.locator('.tab-bar__note-input')
  await expect(note).toBeFocused()
  await note.fill('reviewing the qa run')
  await note.press('Enter')
  await expect(activeTab(page)).toHaveAttribute('title', 'reviewing the qa run')
}

async function newScratchTerminalOpens(page: Page): Promise<void> {
  await runQuickActionFromPanel(page, 'New scratch terminal')
  await expect(activeTab(page)).toContainText('Scratch')
  await projectGroup(page, 'alpha').click()
  await expect(activeTab(page)).toContainText('Terminal')
  await expect(activeTab(page)).not.toContainText('Scratch')
}

async function sessionActions(page: Page): Promise<void> {
  await test.step('Previous tab moves to the tab on the left', () => previousTabMovesLeft(page))
  await test.step('Next and previous recent session switch to the session attended before', () =>
    recentSessionSwitches(page))
  await test.step('Next that needs you reveals a session that rang, in either direction', () =>
    nextWaitingRevealsRungSession(page))
  await test.step('Edit session note writes the note the tab then shows', () =>
    editSessionNoteShowsOnTab(page))
  await test.step('New scratch terminal opens a terminal outside any branch', () =>
    newScratchTerminalOpens(page))
}

// ---------------------------------------------------------------------------
// Navigation actions.
// ---------------------------------------------------------------------------

async function homeAndResumeOpenHome(page: Page): Promise<void> {
  const home = page.getByRole('heading', { name: 'Home', exact: true })
  for (const label of ['Home', 'Resume a conversation…']) {
    await projectGroup(page, 'alpha').click()
    await expect(home).toBeHidden()
    await runQuickActionFromPanel(page, label)
    await expect(home).toBeVisible()
  }
}

async function overviewTogglesWall(page: Page): Promise<void> {
  const wall = page.getByRole('heading', { name: 'Overview', exact: true })
  await runQuickActionFromPanel(page, 'Overview')
  await expect(wall).toBeVisible()
  await runQuickActionFromPanel(page, 'Overview')
  await expect(wall).toBeHidden()
}

async function toggleLogWindowOpensLog(page: Page): Promise<void> {
  const log = page.getByRole('region', { name: 'Application Logs' })
  await runQuickActionFromPanel(page, 'Toggle log window')
  await expect(log).toBeVisible()
  // The log covers the bottom of the band, Quick actions button included.
  await log.locator('.log-window__btn--close').click()
  await expect(log).toBeHidden()
}

async function workspaceActionsMoveActive(page: Page): Promise<void> {
  await projectGroup(page, 'alpha').click()
  await expect.poll(() => activeWorkspaceName(page)).toBe('QA One')
  await runQuickActionFromPanel(page, 'Next workspace')
  await expect.poll(() => activeWorkspaceName(page)).toBe('QA Two')
  await runQuickActionFromPanel(page, 'Previous workspace')
  await expect.poll(() => activeWorkspaceName(page)).toBe('QA One')
}

async function navigationQuickActions(page: Page): Promise<void> {
  await test.step('Home and "Resume a conversation…" both open Home', () =>
    homeAndResumeOpenHome(page))
  await test.step('Overview opens the wall, and running it again closes it', () =>
    overviewTogglesWall(page))
  await test.step('Toggle log window opens the application log', () =>
    toggleLogWindowOpensLog(page))
  await test.step('Next and previous workspace move the active workspace', () =>
    workspaceActionsMoveActive(page))
}

// ---------------------------------------------------------------------------
// Issue actions, against a local Linear.
// ---------------------------------------------------------------------------

async function linkIssueAttachesToBranch(page: Page): Promise<void> {
  await runQuickActionFromPanel(page, 'Link ticket to branch')
  const dialog = page.getByRole('dialog', { name: 'Link a ticket' })
  await dialog.getByPlaceholder('Search, or type a ticket key').fill('login')
  await dialog.locator('.link-issue__row', { hasText: 'OPS-1' }).click()
  await dialog.getByRole('button', { name: 'Link OPS-1' }).click()
  await expect(dialog).toBeHidden()
  await expect(projectGroup(page, 'login-fix')).toContainText('OPS-1')
}

async function viewOpensIssueDrawer(page: Page): Promise<void> {
  await runQuickActionFromPanel(page, 'View OPS-1')
  const drawer = page.getByRole('complementary', { name: 'Issue OPS-1' })
  await expect(drawer.getByRole('heading', { name: 'Fix the login page' })).toBeVisible()
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(drawer).toBeHidden()
}

async function copyIssueKeyFillsClipboard({ page, app }: AppHandle): Promise<void> {
  await app.evaluate(({ clipboard }) => clipboard.writeText('nothing yet'))
  await runQuickActionFromPanel(page, 'Copy ticket key (OPS-1)')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('OPS-1')
}

async function openInLinearOpensBrowser({ page, app }: AppHandle): Promise<void> {
  await runQuickActionFromPanel(page, 'Open OPS-1 in Linear')
  await expect.poll(() => shellOpens(app)).toContain('https://linear.app/acme/issue/OPS-1')
}

const LINEAR_API_KEY = 'lin_api_e2e'

/** The tracker's own state: two issues, neither assigned to the operator. */
function linearState(): LinearState {
  const issue = (identifier: string, title: string, description: string) => ({
    identifier,
    title,
    description,
    state: { name: 'Todo', type: 'unstarted' as const },
    assigneeEmail: null,
    comments: [],
  })
  return {
    apiKey: LINEAR_API_KEY,
    viewer: { name: 'E2E Operator', email: 'operator@example.com' },
    issues: [
      issue('OPS-1', 'Fix the login page', 'It breaks.'),
      issue('OPS-2', 'Ship the audit log', 'Audit.'),
    ],
    operations: [],
  }
}

/** Connects Linear through Settings → Integrations, against the stub. */
async function connectLinear(page: Page): Promise<void> {
  await openSettingsSection(page, 'Integrations')
  await page.locator('#linear-api-key').fill(LINEAR_API_KEY)
  await page.getByRole('button', { name: 'Connect Linear' }).click()
  await expect(page.locator('.integrations__tracker', { hasText: 'Linear' })).toContainText(
    'Connected as operator@example.com'
  )
  await closeSettingsPanel(page)
}

async function changeLinkedIssuePinsSession(page: Page): Promise<void> {
  // The session already resolves to its branch's issue, so the action offers a change.
  await runQuickActionFromPanel(page, 'Change linked ticket')
  const dialog = page.getByRole('dialog', { name: 'Link a ticket' })
  await dialog.getByPlaceholder('Search, or type a ticket key').fill('audit')
  await dialog.locator('.issue-picker__row', { hasText: 'OPS-2' }).click()
  await dialog.getByRole('button', { name: 'Link OPS-2' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('.tab-bar__tab--active .tab-bar__key')).toHaveText('OPS-2')
  await expect(projectGroup(page, 'login-fix')).toContainText('OPS-1')
}

async function issueActions(handle: AppHandle): Promise<void> {
  const { page } = handle
  await createWorkspace(page, 'Tracked', e2eTempDir('issue-'))
  await addAndSelectProject(page, 'Tracked', 'login-fix')
  await connectLinear(page)
  await test.step('Link ticket to branch attaches a searched ticket to the branch', () =>
    linkIssueAttachesToBranch(page))
  await test.step('View opens the linked issue in the drawer', () => viewOpensIssueDrawer(page))
  await test.step('Copy ticket key puts the key on the clipboard', () =>
    copyIssueKeyFillsClipboard(handle))
  await test.step('Open in Linear hands the issue URL to the browser', () =>
    openInLinearOpensBrowser(handle))
  await test.step('Change linked ticket pins a different ticket to the focused session only', () =>
    changeLinkedIssuePinsSession(page))
}

test.describe('core quick actions', () => {
  let handle: AppHandle
  let stub: TrackerStub

  test.beforeAll(async () => {
    stub = await startTrackerStub(linearState())
    handle = await launchApp(undefined, stub.env)
    await allowCredentialsWithoutKeychain(handle.app)
    await recordShellOpens(handle.app)
  })

  test.afterAll(async () => {
    await closeApp(handle)
    await stub.shutDown()
  })

  test(
    'every core action changes what the operator sees, issue actions included',
    { tag: '@mac' },
    async () => {
      const { page } = handle
      await createWorkspace(page, 'QA One', e2eTempDir('qa1-'))
      await createWorkspace(page, 'QA Two', e2eTempDir('qa2-'))
      await addAndSelectProject(page, 'QA One', 'alpha')
      await terminalActions(page)
      await sessionActions(page)
      await navigationQuickActions(page)
      await issueActions(handle)
    }
  )
})
