import { expect, type Page } from '@playwright/test'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { treeSettled } from './extension-page'

// The session views the Home, wall, resume and Quick Actions flows move between.

/** Presses the deck place named `entryName`, unless its view already shows, and waits for the
 * view's region. The entry toggles by its own `aria-current`, which flips with the click; it is
 * read once the branch tree, which slides with that state, has stopped. */
async function showView(page: Page, entryName: RegExp, region: string): Promise<void> {
  const entry = page
    .getByRole('navigation', { name: 'Places' })
    .getByRole('button', { name: entryName })
  await treeSettled(page)
  if ((await entry.getAttribute('aria-current')) !== 'page') await entry.click()
  await expect(page.getByRole('region', { name: region, exact: true })).toBeVisible()
}

/** Shows Home, unless it already is. */
export function openHome(page: Page): Promise<void> {
  return showView(page, /^Home/, 'Home')
}

/** Shows the Wall, unless it already is. */
export function openOverview(page: Page): Promise<void> {
  return showView(page, /^Wall/, 'Wall')
}

/** Waits until a terminal's input owns the keyboard: keys typed before then land on the page. */
export async function expectTerminalFocused(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label')))
    .toBe('Terminal input')
}

/** Types `command` into the terminal on screen and runs it, without waiting for it to finish. */
export async function runInVisibleTerminal(page: Page, command: string): Promise<void> {
  await page.locator('.terminal-pane').filter({ visible: true }).click()
  await expectTerminalFocused(page)
  await page.keyboard.type(command)
  await page.keyboard.press('Enter')
}

/** What the capture hook writes when an agent reports a conversation. */
export function reportConversation(
  profile: string,
  terminalSessionId: string,
  report: { conversationId: string; transcriptPath: string; cwd?: string }
): void {
  const dir = join(profile, 'agent-sessions')
  mkdirSync(dir, { recursive: true })
  const target = join(dir, `${terminalSessionId}.json`)
  // Written aside and renamed into place, as the hook does
  // (packages/core-main/src/agents/agent-session-hook.ts): the watcher consumes a report as
  // soon as its name appears, and one written in place could be read empty.
  const { conversationId, transcriptPath, cwd = dirname(transcriptPath) } = report
  writeFileSync(
    `${target}.tmp`,
    JSON.stringify({
      terminal: terminalSessionId,
      provider: 'claude',
      sessionId: conversationId,
      transcriptPath,
      cwd,
      source: 'startup',
      at: '2026-10-01T09:00:00.000Z',
    })
  )
  renameSync(`${target}.tmp`, target)
}

/** The session records written so far, oldest first. */
function records(page: Page): Promise<Array<{ sessionId: string; description: string | null }>> {
  return page.evaluate(async () => {
    const { data } = await window.electronAPI.sessionRecords.list()
    return data.map((r) => ({ sessionId: r.sessionId, description: r.description }))
  })
}

/**
 * Describes the session in the tab at `index` and returns the id of the terminal it is.
 *
 * Learned the way anything else would: describe the session, then read the
 * record that description created. The capture hook learns it from the
 * environment instead, which no browser context can see.
 */
export async function describeAndLearnId(page: Page, tab: { index: number; text: string }) {
  const known = new Set((await records(page)).map((r) => r.sessionId))
  await page.locator('.tab-bar__tab--session').nth(tab.index).click({ button: 'right' })
  await page.locator('.ctx-menu').getByRole('menuitem', { name: 'Add description…' }).click()
  const box = page.getByRole('textbox', { name: 'What is this session doing?' })
  await box.fill(tab.text)
  await box.press('Enter')
  // The record that carries this description and is new: not just the next one to appear.
  const described = async () =>
    (await records(page)).find((r) => r.description === tab.text && !known.has(r.sessionId))
  await expect.poll(async () => (await described())?.sessionId).toBeTruthy()
  return (await described())!.sessionId
}
