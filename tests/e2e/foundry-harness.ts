import { expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import {
  agentRecordFile,
  launchApp,
  closeApp,
  workspaceRow,
  e2eTempDir,
  inExtensionView,
} from './helpers'
import { extensionPage, treeSettled, type ExtensionView } from './extension-page'
import type { AppHandle } from './helpers'

// Shared helpers for every `tests/e2e/foundry-*.spec.ts` file. Each spec keeps
// its own `handle`/`repo` — a fresh app and a fresh fixture repository, in its
// own `beforeAll` — so tests in one file never depend on what another file (or
// an earlier test in the same file) left behind. These functions take the
// handle explicitly rather than closing over module state, so nothing here can
// grow shared state of its own by accident.

/** Runs `git` against the fixture repo, with any inherited GIT_* stripped so a
 *  git hook running this suite does not point every command at itself, and
 *  returns its trimmed output. */
export function git(repo: string, ...args: string[]): string {
  const env = { ...process.env }
  delete env.GIT_DIR
  delete env.GIT_INDEX_FILE
  delete env.GIT_WORK_TREE
  return execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim()
}

/** A minimal git repository with a real toolchain, exactly what every foundry
 *  spec seeds before launching the app. */
export function makeFixtureRepo(prefix: string): string {
  const repo = e2eTempDir(prefix)
  git(repo, 'init', '-b', 'main')
  git(repo, 'config', 'user.email', 'e2e@example.com')
  git(repo, 'config', 'user.name', 'E2E')
  writeFileSync(join(repo, 'README.md'), '# fixture\n')
  writeFileSync(
    join(repo, 'package.json'),
    JSON.stringify({ name: 'fixture', scripts: { test: 'echo ok', lint: 'echo ok' } }, null, 2)
  )
  git(repo, 'add', '.')
  git(repo, 'commit', '-m', 'initial')
  return repo
}

/** Calls one of the extension's own IPC channels, exactly as its UI does. */
export function foundryChannel(
  handle: AppHandle,
  channel: string,
  payload: unknown = {}
): Promise<unknown> {
  return handle.page.evaluate(
    ([ch, body]) => window.electronAPI.extensionBridge.invoke(ch as string, body),
    [channel, payload] as [string, unknown]
  )
}

/** Runs a script inside Foundry's frame in the main window. */
export function inFoundry<T>(handle: AppHandle, script: string): Promise<T> {
  return inExtensionView<T>(handle, 'foundry', script)
}

type Role = Parameters<ExtensionView['getByRole']>[0]

// The name may go on after a comma, as a tab's count of waiting work does.
export async function clickByName(handle: AppHandle, role: Role, name: string): Promise<void> {
  const view = await extensionPage(handle, 'foundry')
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const control = view.getByRole(role, { name: new RegExp(`^${escaped}(, |$)`) })
  await expect(control).toBeEnabled()
  await control.click()
}

/** Like `clickByName`, but by substring: a hall card's name is its title plus
 *  its standing label, so an exact match on the title alone never lands. */
export async function clickContaining(
  handle: AppHandle,
  role: Role,
  substring: string
): Promise<void> {
  const view = await extensionPage(handle, 'foundry')
  const control = view.getByRole(role, { name: substring })
  await expect(control).toBeEnabled()
  await control.click()
}

export function pressedByLabel(handle: AppHandle, label: string): Promise<string | null> {
  return inFoundry<string | null>(
    handle,
    `(function () {
    var el = document.querySelector('button[aria-label=${JSON.stringify(label)}]')
    return el ? el.getAttribute('aria-pressed') : null
  })()`
  )
}

/** Types into an input inside the view, found by its accessible name. */
export async function fillByName(handle: AppHandle, name: string, value: string): Promise<void> {
  const view = await extensionPage(handle, 'foundry')
  const input = view.getByLabel(name, { exact: true })
  await expect(input).toBeEditable()
  await input.fill(value)
}

export function bodyText(handle: AppHandle): Promise<string> {
  return inFoundry<string>(handle, 'document.body.innerText')
}

/** How many run-graph station buttons the hall overlay has drawn. */
export function stationCount(handle: AppHandle): Promise<number> {
  return inFoundry<number>(
    handle,
    `document.querySelectorAll('button[aria-label*=", attempt "]').length`
  )
}

/** Whether a station button exists whose accessible name starts with `prefix`. */
export function hasStation(handle: AppHandle, prefix: string): Promise<boolean> {
  return inFoundry<boolean>(
    handle,
    `(function () {
    var want = ${JSON.stringify(prefix)}
    var all = document.querySelectorAll('button[aria-label]')
    for (var i = 0; i < all.length; i++) {
      var label = all[i].getAttribute('aria-label') || ''
      if (label.indexOf(want) === 0) return true
    }
    return false
  })()`
  )
}

/** Closes the app and opens it again on the same profile, with Foundry showing. Foundry
 * reads its records from disk once, so a spec that writes them by hand restarts after,
 * as an operator who edited them would. */
export async function restartFoundry(handle: AppHandle, workspaceName: string): Promise<AppHandle> {
  const userDataDir = handle.userDataDir
  await closeApp(handle)
  const next = await launchApp(userDataDir)
  await expect(workspaceRow(next.page, workspaceName)).toBeVisible()
  await openFoundry(next)
  return next
}

/** Opens the Foundry panel and waits until its view has actually rendered
 *  something — polled rather than slept, so this never races the extension's
 *  lazy activation. */
export async function openFoundry(handle: AppHandle): Promise<void> {
  const panel = handle.page.locator('[data-extension-panel="terminator.foundry"]')
  const button = handle.page.locator('button[aria-label="Foundry"]')
  // The band draws its buttons before any panel it restores; wait for it before reading its state.
  await expect(button).toBeVisible()
  // The button toggles. Its aria-pressed is the app's own state and flips with the click; the
  // panel mounts later, so a panel count read now could miss one on its way and close it.
  await treeSettled(handle.page)
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(panel).toHaveCount(1)
  // The channel answers through the main window's own bridge, which needs
  // nothing from the extension's frame — so it is checked first, exactly as
  // every foundry spec's own `beforeAll` used to. Only once the extension has
  // activated is the frame `inFoundry` reaches worth polling for.
  await expect
    .poll(
      async () => (await foundryChannel(handle, 'foundry:order.list').catch(() => null)) !== null
    )
    .toBe(true)
  // The channel answers as soon as the extension host has activated, but the
  // frame `inFoundry` reaches attaches a little later — polled with its
  // rejection caught, since `expect.poll` does not retry a callback that
  // throws, only one whose returned value mismatches.
  await expect
    .poll(async () => {
      try {
        return await inFoundry<number>(handle, `document.querySelectorAll('button').length`)
      } catch {
        return 0
      }
    })
    .toBeGreaterThan(0)
}

/** Shows Forge or Ledger from the app's top bar, where Foundry puts its surfaces. A count after
 *  the name ("Forge, 2 need you") still matches. */
export async function showSurface(handle: AppHandle, name: 'Forge' | 'Ledger'): Promise<void> {
  const tab = handle.page
    .getByRole('radiogroup', { name: 'Foundry surfaces' })
    .getByRole('radio', { name: new RegExp(`^${name}(, |$)`) })
  await tab.click()
  await expect(tab).toHaveAttribute('aria-checked', 'true')
}

/** Opens the Forge tab and waits for its own content to have rendered. */
export async function openForge(handle: AppHandle): Promise<void> {
  await showSurface(handle, 'Forge')
  await expect.poll(() => bodyText(handle)).toMatch(/New order|Steps|All orders|Status wall/)
}

/** Shows the Forge's list of orders, with no order open in it, and waits until the row for `id`
 *  is among them. Coming from another surface counts: the Forge opens on its list. */
export async function listOrdersInForge(handle: AppHandle, id: string): Promise<void> {
  await showSurface(handle, 'Forge')
  const view = await extensionPage(handle, 'foundry')
  await expect(view.locator('button', { hasText: id })).toBeVisible()
}

/** From the order open in the Forge, goes back to the list, and waits until the row for `id` is
 *  among the orders. */
export async function backToOrdersInForge(handle: AppHandle, id: string): Promise<void> {
  await clickByName(handle, 'button', 'All orders')
  const view = await extensionPage(handle, 'foundry')
  await expect(view.locator('button', { hasText: id })).toBeVisible()
}

/** Clicks the listed Forge row whose visible text contains `id`, opening it. */
export async function openListedOrder(handle: AppHandle, id: string): Promise<void> {
  const view = await extensionPage(handle, 'foundry')
  const row = view.locator('button', { hasText: id })
  await expect(row, `no row for ${id} in the Forge`).toBeEnabled()
  await row.click()
}

/** What a supervised agent was started with, as the stand-in agent recorded it over ACP. */
export interface SupervisedLaunch {
  cwd: string
  /** The permission mode set after the session opened; null when none was. */
  mode: string | null
  /** Characters in the first prompt: the whole brief, not a typed line's first kilobyte. */
  briefLength: number
  /** Whether the agent's process saw the parent Claude Code session's bridge. */
  inherited: boolean
}

interface RecordEntry {
  kind: 'session' | 'mode' | 'prompt'
  sessionId: string
  cwd?: string
  inherited?: boolean
  modeId?: string
  length?: number
}

function recordEntries(handle: AppHandle): RecordEntry[] {
  const file = agentRecordFile(handle.userDataDir)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as RecordEntry)
}

/** Where Foundry cuts a lane's checkout, which is where its supervised agents run. */
const FOUNDRY_CHECKOUTS = `${sep}.foundry${sep}orders${sep}`

/** The newest session that ran in a Foundry checkout, once its brief has been sent. */
export function supervisedLaunch(handle: AppHandle): SupervisedLaunch | null {
  const entries = recordEntries(handle)
  const session = entries
    .filter((e) => e.kind === 'session' && e.cwd?.includes(FOUNDRY_CHECKOUTS))
    .at(-1)
  const ofSession = entries.filter((e) => e.sessionId === session?.sessionId)
  const brief = ofSession.find((e) => e.kind === 'prompt')
  if (!session || !brief) return null
  return {
    cwd: session.cwd ?? '',
    mode: ofSession.filter((e) => e.kind === 'mode').at(-1)?.modeId ?? null,
    briefLength: brief.length ?? 0,
    inherited: session.inherited === true,
  }
}

export async function captureFoundry(handle: AppHandle, name: string): Promise<void> {
  const outDir = join(process.cwd(), 'test-results')
  mkdirSync(outDir, { recursive: true })
  const view = await extensionPage(handle, 'foundry')
  writeFileSync(join(outDir, name), await view.screenshot())
}

/** Creates a typed order on `repo` and returns its id; `missing` is the failure's message. */
export async function createTypedOrder(
  handle: AppHandle,
  order: { repo: string; text: string; missing: string }
): Promise<string> {
  const created = (await foundryChannel(handle, 'foundry:order.create', {
    source: { kind: 'typed', text: order.text },
    repoPaths: [order.repo],
  })) as { order?: { id: string } }
  const id = created.order?.id as string
  expect(id, order.missing).toBeTruthy()
  return id
}
