import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchApp, closeApp, createWorkspace, type AppHandle } from './helpers'
import { misalignedOn } from './control-alignment'
import { extensionPage } from './extension-page'
import {
  bodyText,
  captureFoundry,
  clickByName,
  fillByName,
  foundryChannel,
  supervisedLaunch,
  inFoundry,
  listOrdersInForge,
  makeFixtureRepo,
  openFoundry,
  openListedOrder,
  restartFoundry,
  createTypedOrder,
} from './foundry-harness'

// The Forge as one journey: an order opens as a frame, its budgets are set on the Plan
// step, records written by hand are read after a restart, the gate that stopped a run
// raises its budget, and an agreed order runs as a supervised agent in its own worktree.

let handle: AppHandle
let repo: string

test.beforeAll(async () => {
  repo = makeFixtureRepo('foundry-forge-repo-')
  handle = await launchApp()
  await createWorkspace(handle.page, 'Foundry Forge', repo)
  await openFoundry(handle)
})

test.afterAll(async () => {
  await closeApp(handle)
  rmSync(repo, { recursive: true, force: true, maxRetries: 5 })
})

/** Clicks the Forge row whose visible text contains `id`, opening it. */
async function openOrderRow(id: string): Promise<void> {
  await listOrdersInForge(handle, id)
  await openListedOrder(handle, id)
}

/** The fixture repository, its toolchain and nothing else known about it. */
function fixtureContext(): unknown {
  return {
    repos: [{ name: 'fixture', path: repo, lane: 1, baseBranch: 'main', headBranch: '' }],
    toolchain: {
      test: { command: 'echo ok', source: 'package.json' },
      lint: null,
      format: null,
      coverage: null,
      e2e: null,
      build: null,
    },
    entryPoints: [],
    priorArt: [],
    conventions: [],
    houseDocs: [],
  }
}

/** One builder unit on one lane, satisfying AC-1 by touching README.md. */
function oneUnitPlan(): unknown {
  return {
    units: [
      {
        id: 'U-1',
        title: 'greet by name',
        role: 'builder',
        lane: 1,
        dependsOn: [],
        satisfies: ['AC-1'],
        touches: ['README.md'],
        verify: [],
      },
    ],
    lanes: [{ ord: 1, repo: 'fixture', branch: '', role: null, blocks: [], blockedBy: [] }],
    sharedFiles: [],
  }
}

/** The order's one criterion, verified by a test that passes. */
const GREET_TAKES_A_NAME = {
  id: 'AC-1',
  statement: 'greet takes a name',
  priority: 'P1',
  verify: { kind: 'test', command: 'echo ok', assert: 'exit_code == 0' },
  unverifiable: null,
}

/** A complete, agreed order: what the Forge would have filled in. */
function agreedForgeOrder(id: string): unknown {
  return {
    schemaVersion: 1,
    id,
    title: 'Greet by name',
    status: 'agreed',
    source: { kind: 'typed', tracker: null, key: null, url: null },
    writeBack: [],
    stateMapping: { started: null, in_review: null, done: null },
    recipe: null,
    recipeOverriddenBy: null,
    intent: { problem: 'greet says hello', outcome: 'it says hello by name', nonGoals: [] },
    context: fixtureContext(),
    acceptance: [GREET_TAKES_A_NAME],
    risk: { grade: 'P3', triggers: [], blastRadius: ['README.md'], criticalPaths: [] },
    budgets: { agents: 1, wallClockMinutes: 60, tokens: null },
    plan: oneUnitPlan(),
    assumptions: [],
    openQuestions: [],
    redTeam: [],
    provenance: { forgeSession: null, decisions: [], amendments: [] },
    createdAt: '2026-09-06T10:00:00.000Z',
    agreedAt: '2026-09-06T10:00:00.000Z',
  }
}

/** Starts the run, and checks it was accepted with something to run. */
async function startForgeRun(id: string): Promise<void> {
  const started = (await foundryChannel(handle, 'foundry:run.start', { id })) as {
    error?: string
    started?: boolean
    graph?: { nodes: { id: string }[] }
  }
  expect(started.error, 'the run was refused').toBeUndefined()
  expect(started.started, 'nothing was there to run it').toBe(true)
  expect(started.graph?.nodes.length).toBeGreaterThan(0)
}

/** The agent's launch: supervised, in the mode its role earns, with its whole brief, on its own. */
async function expectSupervisedLaunch(): Promise<void> {
  // Read once per look, as one value: the record only grows, and a later session of the run (the
  // newest one counts) must not be read half-way through a field-by-field check.
  const launch = () => {
    const launched = supervisedLaunch(handle)
    return (
      launched && {
        // Never the thing this replaced: an invisible agent approving its own tool calls
        // (`bypassPermissions`). The builder writes anywhere in its checkout, at the default
        // autonomy with auto mode on: `modeFor` gives it auto mode, and Foundry decides what auto
        // mode still asks about.
        mode: launched.mode,
        // It does not carry the parent Claude Code session in with it, which is how an agent ends
        // up waiting on somebody else's bridge for ever.
        inherited: launched.inherited,
        // The whole brief reached it, rather than the first kilobyte of it.
        wholeBrief: launched.briefLength > 1024,
      }
    )
  }
  await expect
    .poll(launch, { message: 'no supervised agent was launched with its brief' })
    .toEqual({ mode: 'auto', inherited: false, wholeBrief: true })

  // It shows in an agent tab, not an invisible process.
  await handle.page.locator('.tab-bar__tab--session').filter({ hasText: 'Builder' }).click()
  await expect(handle.page.getByRole('log', { name: 'Agent transcript' })).toBeVisible()
}

const AGREED_ORDER = 'WO-E2E-1'

/** A complete order, written where the extension keeps its records. The Forge is what fills
 *  one in normally and has its own cover; what is under test is everything after it. */
function writeAgreedOrder(): void {
  const dir = join(repo, '.foundry', 'orders', AGREED_ORDER)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'order.json'), JSON.stringify(agreedForgeOrder(AGREED_ORDER)))
}

async function runLaunchesSupervisedAgent(): Promise<void> {
  await startForgeRun(AGREED_ORDER)

  // The worktree became a project in the sidebar, named for the branch the
  // run cut — which is what makes it findable at all.
  const project = handle.page.locator('.branch-row__name').filter({ hasText: 'wo-e2e-1' })
  await expect(project.first()).toBeVisible()

  // And it is running in a terminal, with the launch script written — held
  // until the tab mounted rather than checked before anything was listening.
  await project.first().click()
  await expectSupervisedLaunch()

  // The agent was told what to build, not merely who it is.
  const branches = execFileSync('git', ['branch', '--list'], { cwd: repo }).toString()
  expect(branches).toContain('wo-e2e-1')

  // The worktree is a real checkout of the fixture repository, cut under the
  // data root rather than inside the repository being worked on.
  const worktrees = execFileSync('git', ['worktree', 'list'], { cwd: repo }).toString()
  expect(worktrees).toContain(join('.foundry', 'orders', AGREED_ORDER, 'worktrees', 'fixture'))
}

/** Run in Foundry's view: where the controls that end an order are, and whether they are on screen. */
const END_CONTROLS = `(function () {
        var wanted = ['Discard this order', 'Delete this order']
        var out = {}
        var all = document.querySelectorAll('button')
        for (var i = 0; i < all.length; i++) {
          var label = (all[i].textContent || '').trim()
          if (wanted.indexOf(label) === -1) continue
          var r = all[i].getBoundingClientRect()
          out[label] = {
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            inView: r.top >= 0 && r.bottom <= window.innerHeight,
          }
        }
        return out
      })()`

/** Both controls that end an order have rendered, and each is on screen. */
async function expectEndControlsOnScreen(offScreen: string): Promise<void> {
  const onScreen = (): Promise<Record<string, { inView: boolean }>> =>
    inFoundry(handle, END_CONTROLS)
  // Polled until both controls have rendered and the layout has settled, in one read each time.
  const inView = async () =>
    Object.fromEntries(Object.entries(await onScreen()).map(([label, box]) => [label, box.inView]))
  await expect
    .poll(inView, { message: `a control that ends an order ${offScreen}` })
    .toEqual({ 'Delete this order': true, 'Discard this order': true })
}

/** Run in Foundry's view: drives every scroller on the surface to its end. */
const SCROLL_EVERYTHING = `(function () {
      var all = document.querySelectorAll('*')
      for (var i = 0; i < all.length; i++) {
        if (all[i].scrollHeight > all[i].clientHeight) all[i].scrollTop = 1e6
      }
    })()`

/** Run in Foundry's view: the open step's height and the window's, or null before it draws. */
const STEP_SIZE = `(function () {
      var el = document.querySelector('section[aria-labelledby="fdry-step-h"]')
      if (!el) return null
      return { height: Math.round(el.getBoundingClientRect().height), viewport: window.innerHeight }
    })()`

/** The open step does not decide how long the page is: the frame bounds it, whatever it holds. */
async function expectStepWithinFrame(): Promise<void> {
  // The order's controls draw before the Forge has read the order ("Loading the order…"),
  // so the step is waited for, not read once after the controls appear.
  const stepFitsTheWindow = async () => {
    const drawn = await inFoundry<{ height: number; viewport: number } | null>(handle, STEP_SIZE)
    return drawn && drawn.height <= drawn.viewport
  }
  await expect
    .poll(stepFitsTheWindow, {
      message: 'the Forge step did not render, or is taller than the window',
    })
    .toBe(true)
}

/** Resolves once the page's viewport is the window's content area: the window resizes at once and
 * the page follows, so a layout read before then is the old window's. */
async function viewportFollowsWindow(): Promise<void> {
  const contentArea = () =>
    handle.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentSize())
  const viewport = () => handle.page.evaluate(() => [window.innerWidth, window.innerHeight])
  await expect.poll(async () => viewport()).toEqual(await contentArea())
}

/** Runs `check` with the main window at `width` x `height`, restoring its size afterwards. */
async function withWindowSize(
  [width, height]: [number, number],
  check: () => Promise<void>
): Promise<void> {
  const before = await handle.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getSize()
  )
  await handle.app.evaluate(
    ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]),
    [width, height]
  )
  await viewportFollowsWindow()
  try {
    await check()
  } finally {
    await handle.app.evaluate(
      ({ BrowserWindow }, size) =>
        BrowserWindow.getAllWindows()[0].setSize(size[0] as number, size[1] as number),
      before
    )
    await viewportFollowsWindow()
  }
}

async function openOrderIsAFrame(): Promise<string> {
  // Asserted as behaviour, not as a stylesheet: the controls are on screen before and after
  // everything that can scroll has scrolled to its end (docs/research/forge-shaping-redesign.md).
  const id = await createTypedOrder(handle, {
    repo,
    text: 'the frame keeps its controls at the foot',
    missing: 'no order was created to open',
  })
  // A window small enough that the rail cannot fit in it, the size the report came from.
  await withWindowSize([1305, 800], async () => {
    await openOrderRow(id)
    await expectEndControlsOnScreen('is off screen before anything is scrolled')
    // The half that used to fail: the controls were the last thing in the page's own scroll.
    await inFoundry(handle, SCROLL_EVERYTHING)
    await expectEndControlsOnScreen('scrolled off the screen')
    await expectStepWithinFrame()
    await expect
      .poll(async () =>
        misalignedOn(await extensionPage(handle, 'terminator.foundry'), 'Forge order')
      )
      .toEqual([])
  })
  return id
}

/** Run in Foundry's view: how tall the page is, and how tall the window. */
const PAGE_HEIGHT = '({ scroll: document.documentElement.scrollHeight, view: window.innerHeight })'

/** Run in Foundry's view: the heights of the children of every seed and input row. */
const ROW_HEIGHTS = `(function () {
    var out = {}
    var rows = document.querySelectorAll('.fdry-seed, .fdry-input')
    for (var i = 0; i < rows.length; i++) {
      var heights = []
      for (var j = 0; j < rows[i].children.length; j++) {
        heights.push(Math.round(rows[i].children[j].getBoundingClientRect().height * 100) / 100)
      }
      out[rows[i].className + ' ' + i] = heights
    }
    return out
  })()`

/** Run in Foundry's view: every element whose own text renders at 16px or more,
 *  the untouched browser default. A container is not blamed for a child's text. */
const OVERSIZED_TEXT = `(function () {
    var out = []
    var all = document.querySelectorAll('body *')
    for (var i = 0; i < all.length; i++) {
      var own = ''
      for (var j = 0; j < all[i].childNodes.length; j++) {
        if (all[i].childNodes[j].nodeType === 3) own += all[i].childNodes[j].textContent
      }
      if (own.trim() === '') continue
      var size = parseFloat(getComputedStyle(all[i]).fontSize)
      if (size >= 16) out.push(all[i].tagName.toLowerCase() + '.' + String(all[i].className || '') + ' "' + own.trim().slice(0, 40) + '" ' + size)
    }
    return out
  })()`

/** Run in Foundry's view, read until it settles: the oversized text of one surface, named for it. */
const oversizedTextOn = (surface: string) => async (): Promise<string[]> =>
  (await inFoundry<string[]>(handle, OVERSIZED_TEXT)).map((item) => `${surface}: ${item}`)

/** The order list fits the window, its row controls share one height, and no text on it renders
 *  at the 16px browser default. Only a browser computes these, so they are read here. */
async function forgeListDrawnToScale(id: string): Promise<void> {
  await listOrdersInForge(handle, id)
  // The rail was 260px whatever the window, so stacked panels ran past the bottom.
  const overflow = async () => {
    const size = await inFoundry<{ scroll: number; view: number }>(handle, PAGE_HEIGHT)
    return size.scroll - size.view
  }
  await expect
    .poll(overflow, { message: 'the Forge needs scrolling to show its orders' })
    .toBeLessThanOrEqual(8)
  // Fields got one height in the shared stylesheet and buttons did not.
  const rowsShareOneHeight = async () => {
    const rows = Object.values(await inFoundry<Record<string, number[]>>(handle, ROW_HEIGHTS))
    return rows.length > 0 && rows.every((heights) => new Set(heights).size === 1)
  }
  await expect
    .poll(rowsShareOneHeight, { message: 'the Forge drew no seed row, or its heights differ' })
    .toBe(true)
  await expect
    .poll(oversizedTextOn('Forge'), { message: 'these render at the untouched 16px default' })
    .toEqual([])
}

async function surfacesDrawnToScale(id: string): Promise<void> {
  await forgeListDrawnToScale(id)
  // The shared stylesheet sets no body size, so a rule that forgets one lands on 16px.
  await expect.poll(() => clickByName(handle, 'button', 'Ledger')).toBe(true)
  await expect.poll(() => bodyText(handle)).toContain('What do I keep rejecting?')
  await expect
    .poll(oversizedTextOn('Ledger'), { message: 'these render at the untouched 16px default' })
    .toEqual([])
}

async function budgetsOf(id: string): Promise<Record<string, number | null>> {
  const view = (await foundryChannel(handle, 'foundry:order.compile', { id })) as {
    order: { budgets: Record<string, number | null> }
  }
  return view.order.budgets
}

/** As the architect writes it: markdown in a question, its reason and an assumption. */
function writeMarkdownQuestion(id: string): void {
  const file = join(repo, '.foundry', 'orders', id, 'order.json')
  const order = JSON.parse(readFileSync(file, 'utf8'))
  order.openQuestions = [
    {
      id: 'Q-1',
      text: 'Hide **done** tickets from the picker?',
      why: 'The picker lists `completed` issues today.\n\n- Hide them\n- Grey them out',
      options: ['Hide *them*', 'Grey them out'],
      recommended: 0,
      answer: null,
      rank: 1,
      confidence: 0.6,
    },
  ]
  order.assumptions = [
    { id: 'A-1', text: 'The filter lives in `Orders.tsx`', struck: false, affects: [] },
  ]
  writeFileSync(file, JSON.stringify(order))
}

/** Run in Foundry's view: whether the markdown rendered, and no raw asterisk is left. */
const RENDERED_MARKDOWN = `(function () {
    function has(sel, text) {
      return Array.prototype.some.call(document.querySelectorAll(sel), function (el) {
        return el.textContent === text
      })
    }
    return {
      bold: has('strong', 'done'),
      code: has('code', 'completed'),
      list: has('li', 'Grey them out'),
      option: has('.fdry-opt em', 'them'),
      noAsterisks: document.body.innerText.indexOf('**') === -1,
    }
  })()`

async function markdownIsRendered(id: string): Promise<void> {
  await openOrderRow(id)
  await expect
    .poll(() => inFoundry<Record<string, boolean>>(handle, RENDERED_MARKDOWN))
    .toEqual({ bold: true, code: true, list: true, option: true, noAsterisks: true })
  await captureFoundry(handle, 'forge-markdown.png')
}

/** Run in Foundry's view: clicks the Plan step, and says whether there was one. */
const CLICK_PLAN_STEP = `(function () {
    var all = document.querySelectorAll('nav[aria-label="Steps"] button')
    for (var i = 0; i < all.length; i++) {
      if ((all[i].textContent || '').indexOf('Plan') !== -1) { all[i].click(); return true }
    }
    return false
  })()`

/** Opens the order's Plan step, and waits for its budget fields. */
async function openPlanStep(): Promise<void> {
  await expect
    .poll(() =>
      inFoundry<boolean>(
        handle,
        `document.querySelector('nav[aria-label="Steps"] button') !== null`
      )
    )
    .toBe(true)

  await expect
    .poll(() => inFoundry<boolean>(handle, CLICK_PLAN_STEP), { message: 'no Plan step' })
    .toBe(true)
  await expect
    .poll(() =>
      inFoundry<boolean>(
        handle,
        `document.querySelector('input[aria-label="Agents at once"]') !== null`
      )
    )
    .toBe(true)
}

/** Sets four agents at once and no limit on minutes, and saves. */
async function setBudgets(id: string): Promise<void> {
  // ADR 056: agents and minutes are the budgets; a count of files is not one.
  expect(
    await fillByName(handle, 'Files touched', '60'),
    'a files-touched field is still offered'
  ).toBe(false)
  await expect
    .poll(() => fillByName(handle, 'Agents at once', '4'), { message: 'no agents field' })
    .toBe(true)
  await expect
    .poll(() =>
      inFoundry<boolean>(
        handle,
        `(function () {
      var box = document.querySelector('input[aria-label="No limit on minutes"]')
      if (!box) return false
      box.click()
      return true
    })()`
      )
    )
    .toBe(true)
  await expect.poll(() => clickByName(handle, 'button', 'Save budgets')).toBe(true)
  await expect
    .poll(() => budgetsOf(id))
    .toMatchObject({
      agents: 4,
      wallClockMinutes: null,
    })
}

/** A gate the Line raised when the run had more agents going than it allows. */
function agentsBudgetGate(id: string) {
  return {
    id: `${id}-budget.exceeded-1`,
    rule: 'budget.exceeded',
    orderId: id,
    nodeId: null,
    summary: 'budgets are the operator’s to set has gone past its agents budget',
    why: 'The order budgets 4 and this run is at 6.',
    evidence: [],
    options: [
      { id: 'raise', label: 'Raise the budget', consequence: 'Work continues with more room.' },
      { id: 'stop', label: 'Stop here', consequence: 'The order is cancelled and reconciled.' },
      { id: 'hold', label: 'Hold', consequence: 'Nothing proceeds until you come back to it.' },
    ],
    defaultIfIgnored: 'hold',
    deadline: null,
    blockedUnits: 1,
    riskGrade: 'P3',
    raisedAt: new Date().toISOString(),
    decision: null,
    breach: { kind: 'agents', limit: 4, actual: 6 },
  }
}

/** Raises the budget from the gate, and checks the order and the gate both say so. */
async function raiseAtGate(id: string, summary: string): Promise<void> {
  // The gate is in the band above the Forge.
  await expect.poll(() => bodyText(handle)).toContain(summary)
  await expect.poll(() => clickByName(handle, 'button', 'Raise the budget')).toBe(true)
  await expect.poll(() => bodyText(handle)).toContain('At least 6.')

  await expect.poll(() => fillByName(handle, 'Agents at once', '8')).toBe(true)
  await expect.poll(() => clickByName(handle, 'button', 'Raise and resume')).toBe(true)
  await expect.poll(async () => (await budgetsOf(id)).agents).toBe(8)
  await expect.poll(() => optionDecidedAt(id)).toBe('raise')
}

/** The option the order's first gate was decided with, or null while the file has none (it is
 * rewritten as the gate is decided, so a read can find it half written). */
function optionDecidedAt(id: string): string | null {
  try {
    const gates = JSON.parse(
      readFileSync(join(repo, '.foundry', 'orders', id, 'gates.json'), 'utf8')
    ) as { decision: { option: string } | null }[]
    return gates[0]?.decision?.option ?? null
  } catch {
    return null
  }
}

async function budgetsSetOnPlan(): Promise<string> {
  const id = await createTypedOrder(handle, {
    repo,
    text: 'budgets are the operator’s to set',
    missing: 'no order was created',
  })
  await openOrderRow(id)
  await openPlanStep()
  await setBudgets(id)
  return id
}

/** Writes what an architect and the Line would have left on disk, and restarts: Foundry
 *  reads its records once, as an operator who edited them would find. */
async function writeRecordsAndRestart(
  budgeted: string
): Promise<{ markdown: string; gate: string }> {
  const markdown = await createTypedOrder(handle, {
    repo,
    text: 'markdown in the forge',
    missing: 'no order was created to open',
  })
  writeMarkdownQuestion(markdown)
  const gate = agentsBudgetGate(budgeted)
  writeFileSync(join(repo, '.foundry', 'orders', budgeted, 'gates.json'), JSON.stringify([gate]))
  writeAgreedOrder()
  handle = await restartFoundry(handle, 'Foundry Forge')
  return { markdown, gate: gate.summary }
}

async function budgetRaisedAtGate(id: string, summary: string): Promise<void> {
  await openOrderRow(id)
  await raiseAtGate(id, summary)
}

test('an open order is a frame whose budgets are set on Plan and raised at the gate, and an agreed order runs as a supervised agent', async () => {
  const step = test.step
  const framed = await step(
    'an open order is a frame, and the controls that end it never scroll away',
    openOrderIsAFrame
  )
  await step('the order list fits the window and every surface draws to the product’s scale', () =>
    surfacesDrawnToScale(framed)
  )
  const budgeted = await step('an order’s budgets are set on the Plan step', budgetsSetOnPlan)
  const written = await step('records written by hand are read after a restart', () =>
    writeRecordsAndRestart(budgeted)
  )
  await step('what the architect writes is shown as markdown in the Forge', () =>
    markdownIsRendered(written.markdown)
  )
  await step('an order’s budgets are raised at the gate that stopped it', () =>
    budgetRaisedAtGate(budgeted, written.gate)
  )
  await step(
    'a run cuts a worktree and launches a supervised agent in a visible terminal',
    runLaunchesSupervisedAgent
  )
})
