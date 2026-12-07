import { test, expect, type Page } from '@playwright/test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  AppHandle,
  launchApp,
  closeApp,
  createWorkspace,
  addAndSelectProject,
  selectProject,
  e2eTempDir,
  runQuickActionFromPanel,
} from './helpers'
import {
  describeAndLearnId,
  expectTerminalFocused,
  openHome,
  openOverview,
  reportConversation,
} from './session-views'

// Resume against the running app. A conversation is reported exactly as the
// capture hook reports one — a file in the profile's agent-sessions directory —
// so the whole path from report to control is exercised without running an
// agent.
// Resume is on the Overview wall's tiles and in the Desk's work-thread drawer, which lists the
// ended sessions of the work it opens.

/** The two terminals on the branch: the first's transcript is there, the second's never was. */
interface Conversations {
  folder: string
  transcript: string
  first: string
  second: string
}

/** Back to the terminal, which Home and the wall cover while one of them is showing. */
async function goToTerminal(page: Page): Promise<void> {
  await selectProject(page, 'Repo One', 'feature-a')
  await expect(page.locator('.terminal-pane').filter({ visible: true }).first()).toBeVisible()
}

/** The agent conversation a terminal's record holds, or null. */
function conversationOf(page: Page, sessionId: string): Promise<string | null> {
  return page.evaluate(async (id) => {
    const { data } = await window.electronAPI.sessionRecords.list()
    return data.find((r) => r.sessionId === id)?.agent?.sessionId ?? null
  }, sessionId)
}

/** The wall's tile for the session described as `name`: proof the wall drew that session. */
function wallTile(page: Page, name: string) {
  return page.locator('.wall-tile', { hasText: name })
}

/** The ids of the terminals the app holds a record for. */
function recordedSessionIds(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const { data } = await window.electronAPI.sessionRecords.list()
    return data.map((record) => record.sessionId)
  })
}

function resumeButtons(page: Page) {
  return page.getByRole('button', { name: /^Resume/ })
}

/** A second terminal on the branch, from the tab bar. */
async function openSecondTerminal(page: Page): Promise<void> {
  await goToTerminal(page)
  await page.getByRole('button', { name: 'New terminal' }).click()
  await expect(page.locator('.tab-bar__tab--session')).toHaveCount(2)
}

/** Two terminals on the one branch, each reporting its own conversation. The report names the
 * terminal it ran in, which is the whole of the pairing — nothing depends on how the agent started. */
async function twoConversationsPairWithTheirSessions(
  handle: AppHandle,
  run: Conversations
): Promise<void> {
  const { page, userDataDir } = handle
  await goToTerminal(page)
  run.first = await describeAndLearnId(page, { index: 0, text: 'resume test' })
  reportConversation(userDataDir, run.first, {
    conversationId: 'conv-first',
    transcriptPath: run.transcript,
  })
  await openSecondTerminal(page)
  run.second = await describeAndLearnId(page, { index: 1, text: 'the other one' })
  reportConversation(userDataDir, run.second, {
    conversationId: 'conv-second',
    transcriptPath: join(run.folder, 'missing.jsonl'),
  })
  await expect.poll(() => conversationOf(page, run.first)).toBe('conv-first')
  await expect.poll(() => conversationOf(page, run.second)).toBe('conv-second')
}

/** Ends the terminal in the tab at `index` the way an agent ending would. */
async function exitTerminal(page: Page, index: number): Promise<void> {
  await goToTerminal(page)
  await page.locator('.tab-bar__tab--session').nth(index).click()
  await page.locator('.terminal-pane').filter({ visible: true }).click()
  // Typing 'exit' before the terminal owns focus lets the keys land on the
  // page instead of the shell, which never sees 'exit' and never closes —
  // exactly the silent failure that made Resume never appear.
  await expectTerminalFocused(page)
  await page.keyboard.type('exit')
  await page.keyboard.press('Enter')
  await openOverview(page)
}

async function goneTranscriptSaysSo(page: Page): Promise<void> {
  await exitTerminal(page, 1)
  await expect(page.getByText('Conversation no longer available')).toBeVisible()
  await expect(resumeButtons(page)).toHaveCount(0)
}

async function stoppedSessionOffersResume(page: Page): Promise<void> {
  await exitTerminal(page, 0)
  await expect(resumeButtons(page)).toHaveCount(1)
}

// Whether a transcript is there is only true as of the moment it was read, and
// the agent owns that file: it can go while the wall is on screen. Coming back to
// the wall has to ask again, or the operator is offered a button that cannot work.
async function goneWhileRunningStopsBeingOffered(page: Page, run: Conversations): Promise<void> {
  rmSync(run.transcript)
  await goToTerminal(page)
  await openOverview(page)
  await expect(page.getByText('Conversation no longer available')).toHaveCount(2)
  await expect(resumeButtons(page)).toHaveCount(0)
}

/** Resumes the stopped conversation from the keyboard, with a focus ring to show
 * where it is: this is the one control that brings work back, and it must not
 * need a mouse. */
async function resumeFromKeyboard(page: Page, run: Conversations): Promise<void> {
  writeFileSync(run.transcript, '{}\n')
  await goToTerminal(page)
  await openOverview(page)
  const resume = resumeButtons(page)
  await expect(resume).toHaveCount(1)
  await resume.focus()
  await expect(resume).toBeFocused()
  await expect
    .poll(() => resume.evaluate((el) => getComputedStyle(el, ':focus-visible').outlineWidth))
    .not.toBe('0px')
  await page.keyboard.press('Enter')
  // The terminal that took the conversation over carries its description.
  await expect(page.locator('.tab-bar__tab--session[title="resume test"]')).toBeVisible()
}

async function firstRun(handle: AppHandle, run: Conversations): Promise<void> {
  const { page } = handle
  await createWorkspace(page, 'Repo One', run.folder)
  await addAndSelectProject(page, 'Repo One', 'feature-a')
  await openOverview(page)
  await test.step('before anything is reported there is nothing to resume', async () => {
    await expect(page.locator('.wall-tile').first()).toBeVisible()
    await expect(resumeButtons(page)).toHaveCount(0)
  })
  await test.step('two conversations on one branch each come back to their own session', () =>
    twoConversationsPairWithTheirSessions(handle, run))
  await openOverview(page)
  await test.step('a running session offers nothing to resume', async () => {
    await expect(wallTile(page, 'resume test')).toBeVisible()
    await expect(wallTile(page, 'the other one')).toBeVisible()
    await expect(resumeButtons(page)).toHaveCount(0)
  })
  await test.step('a conversation whose transcript has gone says so instead', () =>
    goneTranscriptSaysSo(page))
  await test.step('a stopped session offers Resume once its conversation is known', () =>
    stoppedSessionOffersResume(page))
  await test.step('a conversation that goes while the app is running stops being offered', () =>
    goneWhileRunningStopsBeingOffered(page, run))
  await test.step('a conversation that is back is resumed from the keyboard on its branch', () =>
    resumeFromKeyboard(page, run))
}

/** A restart starts no agent on its own, and Home no longer lists the last run's ended
 * conversations (ADR 146); Resume a conversation… still reaches them. */
async function offeredAfterRestart(page: Page): Promise<void> {
  // The app has drawn its workspaces and holds the last run's two records: what an absence is read against.
  await expect(page.locator('.repo-header__name', { hasText: 'Repo One' })).toBeVisible()
  await expect.poll(() => recordedSessionIds(page)).toHaveLength(2)
  await expect(page.locator('.tab-bar__tab--session')).toHaveCount(0)
  await openHome(page)
  const tasks = page.getByRole('region', { name: 'Tasks' })
  await expect(tasks).toBeVisible()
  await expect(tasks.getByText('resume test')).toHaveCount(0)
  await expect(tasks.getByText('the other one')).toHaveCount(0)
}

/** Resume a conversation… reopens the one that ended last and can be resumed, on its branch. */
async function resumedFromQuickActions(page: Page): Promise<void> {
  await runQuickActionFromPanel(page, 'Resume a conversation…')
  await expect(page.locator('.tab-bar__tab--session[title="resume test"]')).toBeVisible()
}

test('a conversation is resumed, and only when it can be', { tag: '@mac' }, async () => {
  const folder = e2eTempDir('resume-')
  const run: Conversations = {
    folder,
    transcript: join(folder, 'conv.jsonl'),
    first: '',
    second: '',
  }
  writeFileSync(run.transcript, '{}\n')
  let handle: AppHandle | undefined = await launchApp()
  try {
    const profile = handle.userDataDir
    await firstRun(handle, run)
    // The transcript is back, so the conversation can be offered after the restart.
    writeFileSync(run.transcript, '{}\n')
    await closeApp(handle)
    handle = undefined
    handle = await launchApp(profile)
    const { page } = handle
    await test.step('a conversation from the last run is off Home, and nothing restarted itself', () =>
      offeredAfterRestart(page))
    await test.step('Resume a conversation… reopens it on its branch', () =>
      resumedFromQuickActions(page))
  } finally {
    await closeApp(handle)
  }
})
