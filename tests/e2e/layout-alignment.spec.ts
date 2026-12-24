import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  animationsSettled,
  closeApp,
  closeSettingsPanel,
  createWorkspace,
  e2eTempDir,
  launchApp,
  openSettingsSection,
  type AppHandle,
} from './helpers'
import { treeSettled } from './extension-page'
import { openHome } from './session-views'
import type { Handoff } from '../../packages/core-shared/src/schemas/handoff.schema'
import type {
  EgressEvent,
  Environment,
} from '../../packages/core-shared/src/schemas/environment.schema'

// No button, key cap or field spills out of its box or sits off its row's centre line, at two
// window sizes, with the stories' tolerances (packages/extension-ui/stories/geometry.ts).
// A key cap "O" once spilled out of "Resume session"; spilledControls names it.

const WINDOW_SIZES = [
  { width: 1280, height: 800 },
  { width: 900, height: 700 },
]

const HOUR_MS = 3_600_000
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString()

function handoff(fields: Partial<Handoff> & Pick<Handoff, 'id' | 'title' | 'steps'>): Handoff {
  return {
    why: 'The agent cannot reach this from its terminal.',
    doneWhen: 'the agent sees the change land',
    claudeSessionId: `claude-${fields.id}`,
    terminalId: null,
    projectDir: '/Users/demo/code/storefront',
    workspaceName: 'storefront',
    branch: 'checkout-gateway',
    createdAt: hoursAgo(2),
    status: 'open',
    doneAt: null,
    doneBy: null,
    ticked: [],
    ...fields,
  }
}

const CHECK = { expect: 'a green check', ifNot: 'tell the agent what you saw' }

const HANDOFFS: Handoff[] = [
  handoff({
    id: 'merge',
    title:
      'Merge the pull request that moves the checkout service onto the new payments gateway and turns on its rate limits',
    steps: [
      {
        action: 'Approve and merge the pull request',
        where: { kind: 'browser', url: 'https://github.com/acme/storefront/pull/491' },
        ...CHECK,
      },
    ],
  }),
  handoff({
    id: 'migrate',
    title: 'Run the database migration against staging',
    steps: [
      {
        action: 'Run the migration without writing anything first',
        where: { kind: 'mac-terminal', folder: '/Users/demo/code/storefront' },
        command:
          'npx prisma migrate deploy --schema packages/db/prisma/schema.prisma --dry-run --skip-generate',
        ...CHECK,
      },
    ],
  }),
  handoff({
    id: 'dns',
    title: 'Point staging DNS at the new load balancer',
    after: ['migrate'],
    steps: [{ action: 'Change the A record', where: { kind: 'other' }, ...CHECK }],
  }),
  handoff({
    id: 'keys',
    title: 'Rotate the payments API key',
    status: 'done',
    doneAt: hoursAgo(1),
    doneBy: 'operator',
    steps: [{ action: 'Rotate the key', where: { kind: 'app' }, ...CHECK }],
  }),
]

function environment(fields: Partial<Environment> & Pick<Environment, 'id' | 'state'>) {
  return {
    worktree: `/Users/demo/code/storefront-${fields.id}`,
    backend: 'apple-container',
    ip: null,
    url: null,
    ports: [],
    egress: null,
    blocked: 0,
    reason: null,
    startedAt: null,
    ...fields,
  } satisfies Environment
}

const ENVIRONMENTS: Environment[] = [
  environment({
    id: 'checkout',
    state: 'up',
    ip: '192.168.64.5',
    url: 'http://localhost:8000',
    ports: [8000, 5432, 6379],
    egress: 'firewall',
    blocked: 3,
    startedAt: hoursAgo(3),
  }),
  environment({ id: 'search', state: 'starting', startedAt: hoursAgo(0.01) }),
  environment({
    id: 'billing',
    state: 'failed',
    reason:
      'The image did not build: step 4 of the Dockerfile, RUN apk add --no-cache nftables curl postgresql-client, exited with code 1 after the package index could not be fetched',
  }),
  environment({ id: 'docs', state: 'down' }),
  environment({
    id: 'retry-budget',
    state: 'up',
    worktree:
      '/Users/demo/code/storefront/.claude/worktrees/checkout_gateway_rate_limits_and_retry_budget',
    repoRoot: '/Users/demo/code/storefront',
  }),
]

const LOG = '[10:02:11] Pulling alpine:3.22\n[10:02:14] Building image from .devcontainer'

const EGRESS: EgressEvent[] = ['telemetry.example.com', 'cdn.example.net'].map((host) => ({
  at: hoursAgo(0.1),
  host,
  method: 'GET',
  path: '/',
  action: 'block',
  status: 403,
  rejectedBy: 'allowlist',
}))

/** Main answers the sample lists in place of its stores, then tells the window they changed. */
async function serveSampleData(app: ElectronApplication): Promise<void> {
  const sample = { handoffs: HANDOFFS, environments: ENVIRONMENTS, log: LOG, egress: EGRESS }
  await app.evaluate(({ ipcMain, BrowserWindow }, data) => {
    const answers: Record<string, unknown> = {
      'handoffs:list': data.handoffs,
      'environments:list': data.environments,
      'environments:logs': { text: data.log },
      'environments:egress': data.egress,
    }
    for (const [channel, answer] of Object.entries(answers)) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, () => ({ data: answer }))
    }
    const contents = BrowserWindow.getAllWindows()[0].webContents
    contents.send('handoffs:changed', data.handoffs)
    contents.send('environments:changed', data.environments)
  }, sample)
}

/** A profile whose settings turn environments on; launchApp keeps a settings file it finds. */
function profileWithEnvironmentsOn(): string {
  const profile = e2eTempDir('profile-')
  writeFileSync(
    join(profile, 'settings.json'),
    JSON.stringify({ global: { environments: { enabled: true } } })
  )
  return profile
}

let handle: AppHandle

test.beforeAll(async () => {
  handle = await launchApp(profileWithEnvironmentsOn())
  // A workspace takes Home past first run, so it shows the handoff queue.
  await createWorkspace(handle.page, 'storefront', e2eTempDir('layout-'))
  await serveSampleData(handle.app)
})

test.afterAll(async () => {
  await closeApp(handle)
})

async function resizeWindow(size: { width: number; height: number }): Promise<void> {
  await handle.app.evaluate(
    ({ BrowserWindow }, { width, height }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(width, height),
    size
  )
  await expect.poll(() => handle.page.evaluate(() => window.innerWidth)).toBe(size.width)
}

const SCREEN_ROOTS = { Handoffs: '.handoffs-screen', Environments: '.environments-screen' }

/** Presses the app band's entry for `screen` unless it shows, and waits for its headline. */
async function openScreen(page: Page, screen: 'Handoffs' | 'Environments'): Promise<void> {
  const entry = page.getByRole('button', { name: new RegExp(`^${screen}`) })
  await treeSettled(page)
  if ((await entry.getAttribute('aria-current')) !== 'page') await entry.click()
  await expect(page.locator(SCREEN_ROOTS[screen]).getByRole('heading', { level: 1 })).toBeVisible()
}

async function showSegment(page: Page, group: string, option: RegExp): Promise<void> {
  const segment = page.getByRole('radiogroup', { name: group }).getByRole('radio', { name: option })
  await segment.click()
  await expect(segment).toHaveAttribute('aria-checked', 'true')
}

async function selectHandoff(page: Page, title: string): Promise<void> {
  const row = page.locator('.handoff-row', { has: page.getByText(title, { exact: true }) })
  await row.click()
  await expect(page.getByRole('article', { name: title })).toBeVisible()
}

// Each function below runs in the page, so it uses only the DOM and the functions sent with it.

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

const CONTROLS = '.tmui-button, .tmui-icon-button, .tmui-kbd'
const BUTTONS = '.tmui-button, .tmui-icon-button'

function nameOf(el: Element): string {
  const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)
  return `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${label}"`
}

function shown(el: Element): boolean {
  const box = el.getBoundingClientRect()
  return box.width > 0 && box.height > 0 && el.checkVisibility()
}

function boxText(box: Box): string {
  return [box.left, box.top, box.right, box.bottom].map((n) => n.toFixed(1)).join(',')
}

function scopeOf(root: string): Element {
  const scope = document.querySelector(root)
  if (scope === null) throw new Error(`${root} is not on screen`)
  return scope
}

/** The part of a text run that shows: cut to every ancestor up to `stop` that clips overflow. */
function shownTextBox(node: Text, stop: Element): Box {
  const range = document.createRange()
  range.selectNodeContents(node)
  let { left, top, right, bottom } = range.getBoundingClientRect()
  for (let el = node.parentElement; el !== null; el = el.parentElement) {
    const style = getComputedStyle(el)
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
      const clip = el.getBoundingClientRect()
      left = Math.max(left, clip.left)
      top = Math.max(top, clip.top)
      right = Math.min(right, clip.right)
      bottom = Math.min(bottom, clip.bottom)
    }
    if (el === stop) break
  }
  return { left, top, right, bottom }
}

/** Every non-blank text run inside `el`, with the box of the part that shows. */
function textParts(el: Element): { node: Text; name: string; box: Box }[] {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const parts: { node: Text; name: string; box: Box }[] = []
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = (node.textContent ?? '').trim()
    if (text === '' || node.parentElement === null || !shown(node.parentElement)) continue
    parts.push({
      node: node as Text,
      name: `text "${text.slice(0, 30)}"`,
      box: shownTextBox(node as Text, el),
    })
  }
  return parts
}

function spillsOutOf(control: Element): string[] {
  const outer = control.getBoundingClientRect()
  const children = [...control.querySelectorAll('*')]
    .filter(shown)
    .map((el) => ({ name: nameOf(el), box: el.getBoundingClientRect() as Box }))
  return [...children, ...textParts(control)]
    .filter(
      ({ box }) =>
        box.left < outer.left - 0.5 ||
        box.top < outer.top - 0.5 ||
        box.right > outer.right + 0.5 ||
        box.bottom > outer.bottom + 0.5
    )
    .map(
      ({ name, box }) =>
        `${nameOf(control)} [${boxText(outer)}]: ${name} spills out [${boxText(box)}]`
    )
}

/** Each button and key cap under `root` whose children or text reach past its edge. */
function spilledControls(root: string): string[] {
  const controls = [...scopeOf(root).querySelectorAll(CONTROLS)].filter(shown)
  return controls.flatMap(spillsOutOf)
}

/** The closest box that lays children out side by side, or a table row. */
function rowOf(el: Element): Element {
  const rows = ['flex', 'inline-flex', 'grid', 'inline-grid', 'table-row']
  let parent = el.parentElement
  while (parent !== null && !rows.includes(getComputedStyle(parent).display)) {
    parent = parent.parentElement
  }
  return parent ?? document.body
}

function offCentrePair(a: Element, b: Element): string | null {
  const ra = a.getBoundingClientRect()
  const rb = b.getBoundingClientRect()
  const sameRow = rowOf(a).contains(b) || rowOf(b).contains(a)
  const sameLine = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > 0
  const centres = [ra.top + ra.height / 2, rb.top + rb.height / 2]
  if (!sameRow || !sameLine || Math.abs(centres[0] - centres[1]) <= 1) return null
  return `${nameOf(a)} and ${nameOf(b)}: centres ${centres[0].toFixed(1)} / ${centres[1].toFixed(1)}`
}

/** Each pair of buttons on one line of one row under `root` whose centres are over 1px apart. */
function offCentreButtons(root: string): string[] {
  const buttons = [...scopeOf(root).querySelectorAll(BUTTONS)].filter(shown)
  return buttons.flatMap((a, i) =>
    buttons
      .slice(i + 1)
      .map((b) => offCentrePair(a, b))
      .filter((found): found is string => found !== null)
  )
}

/** Each command under `root` drawn on more than one line, so a token broke across lines. */
function wrappedCommands(root: string): string[] {
  const commands = [...scopeOf(root).querySelectorAll('.tmui-code-block > code')].filter(shown)
  return commands.flatMap((code) => {
    const range = document.createRange()
    range.selectNodeContents(code)
    const tops = [...range.getClientRects()].map((rect) => rect.top)
    const wraps = Math.max(...tops) - Math.min(...tops) > 4
    return wraps ? [`${nameOf(code)} wraps over ${code.getBoundingClientRect().height}px`] : []
  })
}

/** Each text run in a `rows` row, outside any button, that runs into one of the row's buttons. */
function textOverButtons(rows: string): string[] {
  return [...document.querySelectorAll(rows)].filter(shown).flatMap((row) => {
    const buttons = [...row.querySelectorAll(BUTTONS)].filter(shown)
    const texts = textParts(row).filter(
      ({ node }) => node.parentElement?.closest('button') === null
    )
    return texts.flatMap(({ name, box }) =>
      buttons
        .filter((button) => {
          const b = button.getBoundingClientRect()
          const across = box.left < b.right - 0.5 && b.left < box.right - 0.5
          return across && box.top < b.bottom - 0.5 && b.top < box.bottom - 0.5
        })
        .map((button) => `${name} [${boxText(box)}] runs into ${nameOf(button)}`)
    )
  })
}

/** Each element matching `paths` whose text is wider than its box, so part of it is cut off. */
function clippedPaths(paths: string): string[] {
  return [...document.querySelectorAll(paths)]
    .filter(shown)
    .filter((path) => path.scrollWidth > path.clientWidth)
    .map((path) => `${nameOf(path)} is cut: ${path.scrollWidth}px in ${path.clientWidth}px`)
}

/** The fields matching `fields` when they do not all start within 1px of one top. */
function staggeredTops(fields: string): string[] {
  const boxes = [...document.querySelectorAll(fields)].filter(shown)
  const tops = boxes.map((el) => el.getBoundingClientRect().top)
  if (tops.length < 2) return [`${fields}: ${tops.length} shown, expected a row`]
  return Math.max(...tops) - Math.min(...tops) > 1 ? [`${fields} start at ${tops.join(' / ')}`] : []
}

/** Each step number under `root` whose glyph box sits over 1px off its circle's centre. */
function offCentreMarkers(root: string): string[] {
  const ticks = [...scopeOf(root).querySelectorAll('.handoff-step__tick')].filter(shown)
  return ticks.flatMap((tick) => {
    const circle = tick.getBoundingClientRect()
    const mark = tick.querySelector(':scope > span')!.getBoundingClientRect()
    const dx = mark.left + mark.width / 2 - (circle.left + circle.width / 2)
    const dy = mark.top + mark.height / 2 - (circle.top + circle.height / 2)
    if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) return []
    return [`${nameOf(tick)}: mark off centre by ${dx.toFixed(1)}, ${dy.toFixed(1)}`]
  })
}

/** Each button under `root` that another element's bottom border runs through or touches. */
function buttonsOnDividers(root: string): string[] {
  const scope = scopeOf(root)
  const dividers = [scope, ...scope.querySelectorAll('*')].filter(
    (el) => shown(el) && parseFloat(getComputedStyle(el).borderBottomWidth) > 0
  )
  const buttons = [...scope.querySelectorAll(BUTTONS)].filter(shown)
  return buttons.flatMap((button) => {
    const b = button.getBoundingClientRect()
    return dividers
      .filter((divider) => !divider.contains(button) && !button.contains(divider))
      .filter((divider) => {
        const d = divider.getBoundingClientRect()
        const across = d.left < b.right && b.left < d.right
        return across && d.bottom > b.top - 1 && d.bottom - 1 < b.bottom + 1
      })
      .map(
        (divider) =>
          `${nameOf(divider)} line at ${divider.getBoundingClientRect().bottom.toFixed(1)} meets ${nameOf(button)} [${boxText(b)}]`
      )
  })
}

const IN_PAGE = [
  nameOf,
  shown,
  boxText,
  scopeOf,
  shownTextBox,
  textParts,
  spillsOutOf,
  spilledControls,
  rowOf,
  offCentrePair,
  offCentreButtons,
  wrappedCommands,
  textOverButtons,
  clippedPaths,
  staggeredTops,
  offCentreMarkers,
  buttonsOnDividers,
]

type Check =
  | typeof spilledControls
  | typeof offCentreButtons
  | typeof wrappedCommands
  | typeof textOverButtons
  | typeof clippedPaths
  | typeof staggeredTops
  | typeof offCentreMarkers
  | typeof buttonsOnDividers

// The helpers' own source only: every value reaches the page as an argument.
const MEASURE_IN_PAGE = `({ CONTROLS, BUTTONS, check, target }) => {
  ${IN_PAGE.map(String).join('\n')}
  const checks = { spilledControls, offCentreButtons, wrappedCommands, textOverButtons, clippedPaths, staggeredTops, offCentreMarkers, buttonsOnDividers }
  return checks[check](target)
}`

/** What `check` finds on `page` for `target`, read once transitions have ended. */
async function measure(page: Page, check: Check, target: string): Promise<string[]> {
  await animationsSettled(page)
  const args = { CONTROLS, BUTTONS, check: check.name, target }
  const measureInPage = await page.evaluateHandle<(given: typeof args) => string[]>(MEASURE_IN_PAGE)
  return measureInPage.evaluate((run, given) => run(given), args)
}

/** Spilled and off-centre buttons under `root`. */
async function buttonFaults(page: Page, root: string): Promise<string[]> {
  return [
    ...(await measure(page, spilledControls, root)),
    ...(await measure(page, offCentreButtons, root)),
  ]
}

const HANDOFFS_SCREEN = '.handoffs-screen'
const ENVIRONMENTS_SCREEN = '.environments-screen'
const ENVIRONMENT_ROWS = 'tr.environments-screen__row, .environments-screen__failure'
const PANEL = '.environment-panel'

/** The faults in the reader of the handoff titled `title`. */
async function readerFaults(page: Page, title: string): Promise<string[]> {
  await selectHandoff(page, title)
  return [
    ...(await buttonFaults(page, HANDOFFS_SCREEN)),
    ...(await measure(page, offCentreMarkers, HANDOFFS_SCREEN)),
  ]
}

async function handoffReadersHoldTheirButtons(): Promise<void> {
  const { page } = handle
  await openScreen(page, 'Handoffs')
  await showSegment(page, 'Show', /^Open/)
  const merge = await readerFaults(page, HANDOFFS[0].title)
  const migrate = await readerFaults(page, HANDOFFS[1].title)
  const command = await measure(page, wrappedCommands, HANDOFFS_SCREEN)
  const dns = await readerFaults(page, HANDOFFS[2].title)

  expect(command).toEqual([])
  expect([...merge, ...migrate, ...dns]).toEqual([])
}

async function reopenHoldsItsKeyCap(): Promise<void> {
  const { page } = handle
  await openScreen(page, 'Handoffs')
  await showSegment(page, 'Show', /^Done/)
  await expect(page.getByRole('button', { name: /Reopen/ })).toBeVisible()

  expect(await buttonFaults(page, HANDOFFS_SCREEN)).toEqual([])
}

/** Button faults on the Environments screen, and row text that runs into a row's buttons. */
async function environmentRowFaults(page: Page): Promise<string[]> {
  return [
    ...(await buttonFaults(page, ENVIRONMENTS_SCREEN)),
    ...(await measure(page, textOverButtons, ENVIRONMENT_ROWS)),
  ]
}

async function environmentRowsHoldTheirButtons(): Promise<void> {
  const { page } = handle
  await openScreen(page, 'Environments')
  await showSegment(page, 'Show', /^Active/)
  await expect(page.getByRole('alert')).toBeVisible()
  const active = await environmentRowFaults(page)
  await showSegment(page, 'Show', /^All/)
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible()
  const all = await environmentRowFaults(page)

  expect([...active, ...all]).toEqual([])
}

async function environmentPathsShowWhole(): Promise<void> {
  const { page } = handle
  await openScreen(page, 'Environments')
  await showSegment(page, 'Show', /^All/)
  await expect(
    page.getByRole('row', { name: 'checkout_gateway_rate_limits_and_retry_budget' })
  ).toBeVisible()

  expect(await measure(page, clippedPaths, '.environments-screen__path')).toEqual([])
}

/** The faults in the open panel once its `tab` tab shows. */
async function panelTabFaults(page: Page, tab: 'Network' | 'Log' | 'Ports'): Promise<string[]> {
  const sections = page.getByRole('tablist', { name: 'Environment sections' })
  await sections.getByRole('tab', { name: new RegExp(`^${tab}`) }).click()
  await expect(sections.getByRole('tab', { selected: true })).toContainText(tab)
  return (await buttonFaults(page, PANEL)).map((fault) => `${tab}: ${fault}`)
}

async function panelTabsHoldTheirButtons(): Promise<void> {
  const { page } = handle
  await openScreen(page, 'Environments')
  await page
    .getByRole('row', { name: 'storefront-checkout' })
    .getByRole('button', { name: 'Open panel' })
    .click()
  const network = await panelTabFaults(page, 'Network')
  const log = await panelTabFaults(page, 'Log')
  const ports = await panelTabFaults(page, 'Ports')
  await page
    .getByRole('complementary', { name: 'Environment' })
    .getByRole('button', { name: 'Close' })
    .click()

  expect([...network, ...log, ...ports]).toEqual([])
}

async function homeHandoffButtonsClearTheLine(): Promise<void> {
  const { page } = handle
  await openHome(page)
  const handoffs = page.getByRole('region', { name: 'Handoffs' })
  await expect(handoffs.getByRole('button', { name: 'Mark done' })).toBeVisible()

  expect(await measure(page, buttonsOnDividers, 'section[aria-label="Handoffs"]')).toEqual([])
}

async function sizeFieldsStartAtOneTop(): Promise<void> {
  const { page } = handle
  await openSettingsSection(page, 'Terminal')
  await page.getByRole('spinbutton', { name: 'Max running' }).scrollIntoViewIfNeeded()
  const found = await measure(page, staggeredTops, '.environments-settings__input')
  await closeSettingsPanel(page)

  expect(found).toEqual([])
}

for (const size of WINDOW_SIZES) {
  test.describe(`in a ${size.width}x${size.height} window`, () => {
    test.beforeEach(async () => {
      await resizeWindow(size)
    })
    test(
      'Handoffs: each reader holds its buttons and key caps, centred, and keeps a command on one line',
      handoffReadersHoldTheirButtons
    )
    test('Handoffs Done: Reopen holds its R key cap', reopenHoldsItsKeyCap)
    test(
      'Environments: rows hold their buttons on one centre line, clear of the row text',
      environmentRowsHoldTheirButtons
    )
    test('Environments: each worktree path shows whole, never cut', environmentPathsShowWhole)
    test(
      'Environment panel: each tab holds its header and tab buttons on one centre line',
      panelTabsHoldTheirButtons
    )
    test(
      "Home Handoffs: the first row's buttons sit clear of every divider line",
      homeHandoffButtonsClearTheLine
    )
    test('Settings: the three environment size fields start at one top', sizeFieldsStartAtOneTop)
  })
}
