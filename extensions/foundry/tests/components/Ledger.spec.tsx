import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import React from 'react'
import { Ledger } from '../../src/components/Ledger.js'
import { createChangeBus } from '../helpers/change-bus.js'

// The record, read-only apart from one button. Proposals appear when the
// operator presses it and at no other time.

const ENTRIES = [
  {
    at: '2026-09-05T10:00:00.000Z',
    orderId: 'WO-1',
    actor: 'operator',
    action: 'gate.decided',
    subject: 'G-1',
    reason: 'risk.p0 -> send_back: the token comparison is not constant time',
    evidence: [],
  },
  {
    at: '2026-09-04T10:00:00.000Z',
    orderId: 'WO-2',
    actor: 'rule:budget.exceeded',
    action: 'gate.default',
    subject: 'G-2',
    reason: 'no answer by the deadline',
    evidence: [],
  },
]

const PROPOSAL = {
  id: 'curator-hardcodes-the-timeout',
  asserts: '`U-9` hardcodes the timeout',
  rung: 'L3',
  origin: 'curator:2026-09-01T10:00:00.000Z/U-1',
  occurrences: 3,
  citations: [
    {
      ref: '2026-09-01T10:00:00.000Z/U-1',
      at: '2026-09-01T10:00:00.000Z',
      actor: 'operator',
      action: 'review.rejected',
      subject: 'U-1',
      reason: '`U-1` hardcodes the timeout',
    },
  ],
}

const FACTORY_METRICS = {
  window: '30d',
  orders: [
    {
      orderId: 'WO-1',
      title: 'Ship the thing',
      shipped: true,
      leadTimeMs: 80 * 60_000,
      yourTimeMs: 45_000,
      reworks: 1,
      ciRounds: 2,
      sessions: 3,
      firstPass: false,
    },
  ],
  shipped: 1,
  medianLeadTimeMs: 80 * 60_000,
  medianYourTimeMs: 45_000,
  firstPassYield: 0.5,
  reworksPerOrder: 1,
  ciRoundsPerOrder: 2,
  sessionsPerOrder: 3,
  forgeFollowUps: 4,
  forgeDecisionsStruckShare: 0.25,
}

let invoke: ReturnType<typeof vi.fn>
let bus = createChangeBus()

/** What each channel answers; `over` replaces the record's query fields and any answer. */
function ledgerReplies(
  over: Record<string, unknown>
): Record<string, (payload?: { since?: string; actor?: string }) => unknown> {
  return {
    'foundry:ledger.query': (payload) => ({
      entries: ENTRIES,
      total: 2,
      actors: ['operator', 'rule:budget.exceeded'],
      actions: ['gate.decided', 'gate.default'],
      orders: ['WO-1', 'WO-2'],
      ...over,
      ...weekTotal(over.week as WeekTotals | undefined, payload),
    }),
    'foundry:rules.propose': () => ({ proposals: over.proposals ?? [] }),
    'foundry:rules.decide': () => over.decide ?? { ok: true, accepted: true },
    'foundry:rules.inForce': () => over.inForce ?? { rules: [], declined: [] },
    'foundry:rules.remove': () => over.remove ?? { ok: true, removed: true },
    'foundry:factory.metrics': () => over.factoryMetrics ?? FACTORY_METRICS,
  }
}

interface WeekTotals {
  all: number
  yours: number
}

/** The record's week answers `since` with the decisions it holds, or the operator's alone. */
function weekTotal(week: WeekTotals | undefined, payload?: { since?: string; actor?: string }) {
  if (week === undefined || payload?.since === undefined) return {}
  return { total: payload.actor === 'operator' ? week.yours : week.all }
}

let recordUsage = vi.fn()
let onOpenForge = vi.fn()

function mount(over: Record<string, unknown> = {}) {
  recordUsage = vi.fn()
  bus = createChangeBus()
  const replies = ledgerReplies(over)
  invoke = vi.fn(async (channel: string, payload?: { since?: string; actor?: string }) =>
    channel in replies ? replies[channel](payload) : {}
  )
  Object.assign(window, {
    electronAPI: {
      usage: { record: recordUsage },
      extensionBridge: { invoke, on: bus.on },
    },
  })
  onOpenForge = vi.fn()
  render(<Ledger onOpenForge={onOpenForge} />)
}

beforeEach(() => vi.clearAllMocks())

describe('the headline', () => {
  it("counts this week's decisions and how many of them were yours", async () => {
    mount({ week: { all: 41, yours: 9 } })
    await screen.findByRole('heading', { name: '41 decisions this week. You made 9 of them.' })
  })

  it('says so when no decision was made this week', async () => {
    mount({ week: { all: 0, yours: 0 } })
    await screen.findByRole('heading', { name: 'No decisions this week.' })
  })
})

describe('the record while it is open', () => {
  /** The record's own reads, not the headline's counts of the week. */
  const queries = () =>
    invoke.mock.calls.filter((c) => c[0] === 'foundry:ledger.query' && !c[1]?.since).length

  it('is read again when an entry is appended, and not when only a gate changes', async () => {
    mount()
    await waitFor(() => expect(queries()).toBe(1))

    // The settle window is a timer; run it out on a fake clock to prove no read is scheduled.
    vi.useFakeTimers()
    bus.emit({ kind: 'gates', orderId: 'WO-1' })
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()
    expect(queries()).toBe(1)

    bus.emit({ kind: 'ledger', orderId: 'WO-1' })
    await waitFor(() => expect(queries()).toBe(2))
  })
})

/** The rows, not the filter options, which carry the same words. */
function rowText(): string[] {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent ?? '')
}

describe('reading the record', () => {
  describe('who decided', whoDecidedTests)
  describe('filters', filtersTests)
  describe('filtering by who and what', filteringByWhoAndWhatTests)
  describe('counts and empty', countsAndEmptyTests)
  describe('a filter that matches nothing', filteredOutTests)
})

function whoDecidedTests() {
  it('counts the Ledger once when it is shown', async () => {
    mount()
    await screen.findByText('G-1')
    expect(recordUsage).toHaveBeenCalledExactlyOnceWith('ledger')
  })

  it('shows who decided, what in plain words, about what and why', async () => {
    mount()
    await screen.findByText('G-1')
    const [first] = rowText()
    expect(first).toContain('operator')
    expect(first).toContain('Gate decided')
    expect(first).not.toContain('gate.decided')
    expect(first).toContain('G-1')
    expect(first).toContain('not constant time')
  })

  it('distinguishes a decision a rule took from one the operator took', async () => {
    mount()
    await screen.findByText('G-1')
    expect(rowText()[1]).toContain('rule:budget.exceeded')
  })
}

function filtersTests() {
  it('offers only the filter values that occur', async () => {
    mount()
    await screen.findByText('G-1')
    expect(screen.getByRole('option', { name: 'rule:budget.exceeded' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'WO-2' })).toBeTruthy()
  })

  it('filters by order', async () => {
    const user = userEvent.setup()
    mount()
    await screen.findByText('G-1')
    await user.selectOptions(await screen.findByLabelText('Order'), 'WO-2')
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'foundry:ledger.query',
        expect.objectContaining({ orderId: 'WO-2' })
      )
    )
  })
}

function filteringByWhoAndWhatTests() {
  it('filters by who decided', async () => {
    const user = userEvent.setup()
    mount()
    await screen.findByText('G-1')
    await user.selectOptions(await screen.findByLabelText('Decided by'), 'operator')
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'foundry:ledger.query',
        expect.objectContaining({ actor: 'operator' })
      )
    )
  })

  it('filters by action', async () => {
    const user = userEvent.setup()
    mount()
    await screen.findByText('G-1')
    await user.selectOptions(await screen.findByLabelText('Action'), 'gate.default')
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'foundry:ledger.query',
        expect.objectContaining({ action: 'gate.default' })
      )
    )
  })
}

function countsAndEmptyTests() {
  it('says how much of the record it is showing', async () => {
    mount()
    await screen.findByText('G-1')
    expect(screen.getByText(/showing/).textContent).toBe('showing 2 of 2')
  })

  it('says so when nothing has been recorded', async () => {
    mount({ entries: [], total: 0, actors: [], actions: [], orders: [] })
    await screen.findByRole('heading', { name: 'Nothing recorded yet' })
  })

  // The tab is the parent's state, so the action's whole effect is the callback.
  it('offers a way to the Forge when nothing has been recorded', async () => {
    const user = userEvent.setup()
    mount({ entries: [], total: 0, actors: [], actions: [], orders: [] })
    await user.click(await screen.findByRole('button', { name: 'Open the Forge' }))
    expect(onOpenForge).toHaveBeenCalledTimes(1)
  })
}

// The record has entries, but the filters hide them all: say so, and offer to clear them.
function filteredOutTests() {
  it('says the filters match nothing rather than that nothing was recorded', async () => {
    mount({ entries: [], total: 2 })
    await screen.findByRole('heading', { name: 'No entries match these filters' })
    expect(screen.queryByRole('heading', { name: 'Nothing recorded yet' })).toBeNull()
  })

  it('clears the filters when asked to show every entry', async () => {
    const user = userEvent.setup()
    mount({ entries: [], total: 2 })
    const order = (await screen.findByLabelText('Order')) as HTMLSelectElement
    await user.selectOptions(order, 'WO-2')
    await user.click(await screen.findByRole('button', { name: 'Show every entry' }))
    await waitFor(() => expect(order.value).toBe(''))
  })
}

describe('asking what it keeps rejecting (FR-076)', () => {
  describe('asking', ledgerAskingTests)
  describe('citations and threshold', citationsAndThresholdTests)
  describe('accepting', ledgerAcceptingTests)
  describe('declining and refusals', decliningAndRefusalsTests)
})

const IN_FORCE = {
  rules: [
    {
      id: 'curator-hardcodes-the-timeout',
      asserts: 'no unit hardcodes a timeout',
      rung: 'data-root',
      origin: 'curator:2026-09-01T10:00:00.000Z/U-1',
    },
  ],
  declined: [],
}

function ledgerAskingTests() {
  it('proposes nothing until asked', async () => {
    mount({ proposals: [PROPOSAL] })
    await screen.findByText('G-1')
    expect(screen.queryByText('Proposed rules')).toBeNull()
    expect(invoke.mock.calls.filter((c) => c[0] === 'foundry:rules.propose')).toHaveLength(0)
  })

  it('asks only when the operator presses the button', async () => {
    const user = userEvent.setup()
    mount({ proposals: [PROPOSAL] })
    await screen.findByText('G-1')
    await user.click(await screen.findByRole('button', { name: /keep rejecting/ }))
    await screen.findByText('Proposed rules')
  })
}

function citationsAndThresholdTests() {
  it('shows the citations the proposal derives from', async () => {
    const user = userEvent.setup()
    mount({ proposals: [PROPOSAL] })
    await screen.findByText('G-1')
    await user.click(await screen.findByRole('button', { name: /keep rejecting/ }))
    await screen.findByText('Proposed rules')
    expect(screen.getByText(/3 rejections/)).toBeTruthy()
    // The proposal's own words, and the entry it derives from.
    expect(screen.getByText(PROPOSAL.asserts)).toBeTruthy()
    expect(screen.getByRole('listitem').textContent).toContain('U-1')
  })

  it('explains the threshold rather than showing an empty box', async () => {
    const user = userEvent.setup()
    mount({ proposals: [] })
    await screen.findByText('G-1')
    await user.click(await screen.findByRole('button', { name: /keep rejecting/ }))
    await screen.findByText(/three times/)
  })
}

function ledgerAcceptingTests() {
  it('accepts one, and says what that means', async () => {
    const user = userEvent.setup()
    mount({ proposals: [PROPOSAL] })
    await screen.findByText('G-1')
    await user.click(await screen.findByRole('button', { name: /keep rejecting/ }))
    await screen.findByText('Proposed rules')

    await user.click(await screen.findByRole('button', { name: /Accept/ }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('foundry:rules.decide', {
        proposalId: PROPOSAL.id,
        accept: true,
      })
    )
    expect(screen.getByText(/in force from the next run/)).toBeTruthy()
  })
}

function decliningAndRefusalsTests() {
  it('turns one down for good', async () => {
    const user = userEvent.setup()
    mount({ proposals: [PROPOSAL] })
    await screen.findByText('G-1')
    await user.click(await screen.findByRole('button', { name: /keep rejecting/ }))
    await screen.findByText('Proposed rules')

    await user.click(await screen.findByRole('button', { name: /Never propose this/ }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('foundry:rules.decide', {
        proposalId: PROPOSAL.id,
        accept: false,
      })
    )
    expect(screen.getByText(/will not be offered again/)).toBeTruthy()
  })

  it('reports a refusal rather than claiming the rule was accepted', async () => {
    const user = userEvent.setup()
    mount({ proposals: [PROPOSAL], decide: { error: 'The ledger no longer supports it.' } })
    await screen.findByText('G-1')
    await user.click(await screen.findByRole('button', { name: /keep rejecting/ }))
    await screen.findByText('Proposed rules')

    await user.click(await screen.findByRole('button', { name: /Accept/ }))
    await screen.findByText(/no longer supports/)
    // Still listed, because it was not decided.
    expect(screen.getByText(PROPOSAL.asserts)).toBeTruthy()
  })
}

describe('removing an accepted check (FR-081)', () => {
  describe('in force', inForceTests)
  describe('removing', removingTests)
  describe('what was turned down', whatWasTurnedDownTests)
  describe('declined checks', declinedChecksTests)
  describe('an empty panel', anEmptyPanelTests)
})

function inForceTests() {
  it('shows the checks the operator accepted, with what each asserts', async () => {
    mount({ inForce: IN_FORCE })
    await screen.findByText('Checks you accepted')
    expect(screen.getByText('no unit hardcodes a timeout')).toBeTruthy()
  })
}

function removingTests() {
  it('takes a check back out, and says it is gone and will not come back', async () => {
    const user = userEvent.setup()
    mount({ inForce: IN_FORCE })
    await screen.findByText('Checks you accepted')
    await user.click(await screen.findByRole('button', { name: /Remove this check/ }))
    await screen.findByText(/no longer in force/)
    expect(invoke).toHaveBeenCalledWith('foundry:rules.remove', {
      ruleId: 'curator-hardcodes-the-timeout',
    })
  })

  it('reports a refusal rather than claiming the check was removed', async () => {
    const user = userEvent.setup()
    mount({ inForce: IN_FORCE, remove: { error: 'docs-in-pr is not yours to remove.' } })
    await screen.findByText('Checks you accepted')
    await user.click(await screen.findByRole('button', { name: /Remove this check/ }))
    await screen.findByText(/not yours to remove/)
    expect(screen.queryByText(/no longer in force/)).toBeNull()
  })
}

function whatWasTurnedDownTests() {
  it('shows what was turned down, and why, so the removal is readable back', async () => {
    mount({
      inForce: {
        rules: [],
        declined: [{ id: 'curator-hardcodes-the-timeout', reason: 'it fired on everything' }],
      },
    })
    await screen.findByText('Checks you accepted')
    expect(screen.getByText(/it fired on everything/)).toBeTruthy()
  })
}

function declinedChecksTests() {
  it('names a declined check by what it would have checked, never by its id', async () => {
    mount({
      inForce: {
        rules: [],
        declined: [
          {
            id: 'curator-hardcodes-the-timeout',
            reason: 'it fired on everything',
            asserts: 'The sync timeout is read from settings.',
          },
          { id: 'curator-skips-the-lint-step', reason: 'noise', asserts: null },
        ],
      },
    })
    await screen.findByText('Checks you accepted')
    expect(screen.getByText(/The sync timeout is read from settings\./)).toBeTruthy()
    expect(screen.getByText(/Skips the lint step/)).toBeTruthy()
    expect(document.body.textContent).not.toContain('curator-')
  })
}

function anEmptyPanelTests() {
  it('shows the panel not at all when there is nothing in force and nothing declined', async () => {
    mount()
    await screen.findByText('G-1')
    expect(screen.queryByText('Checks you accepted')).toBeNull()
  })
}

describe('the skills in force', () => {
  it('lists a skill available across the rungs, with the rung it came from', async () => {
    mount({ inForce: { rules: [], declined: [], skills: [{ id: 'ci-fix', rung: 'built-in' }] } })
    await screen.findByText('Skills in force')
    expect(screen.getByText(/ci-fix/)).toBeTruthy()
    expect(screen.getByText(/built into Foundry/)).toBeTruthy()
  })

  it('shows the panel not at all when nothing is available', async () => {
    mount()
    await screen.findByText('G-1')
    expect(screen.queryByText('Skills in force')).toBeNull()
  })
})

/** A tile's value: its text after the question that names it. */
function tileValue(label: string): string | undefined {
  return screen.getByRole('group', { name: label }).textContent?.slice(label.length)
}

describe('the Factory view (FR: the factory’s numbers)', () => {
  describe('switching', ledgerSwitchingTests)
  describe('null numbers', nullNumbersTests)
  describe('windows', ledgerWindowsTests)
})

function ledgerSwitchingTests() {
  it('stays on Record until asked', async () => {
    mount()
    await screen.findByText('G-1')
    expect(invoke.mock.calls.filter((c) => c[0] === 'foundry:factory.metrics')).toHaveLength(0)
  })

  it('shows the 30-day tiles and a per-order row when switched to Factory', async () => {
    const user = userEvent.setup()
    mount()
    await screen.findByText('G-1')
    await user.click(await screen.findByRole('tab', { name: 'Factory' }))
    await screen.findByText('Ship the thing')

    expect(tileValue('Shipped')).toBe('1')
    expect(tileValue('Median lead time')).toBe('1 h 20 min')
    expect(tileValue('First-pass yield')).toBe('50%')

    const row = screen.getByRole('row', { name: /Ship the thing/ })
    expect(row.textContent).toContain('✓')
    expect(row.textContent).toContain('1 h 20 min')
  })
}

function nullNumbersTests() {
  it('renders a null number as —, never 0', async () => {
    const user = userEvent.setup()
    mount({
      factoryMetrics: {
        ...FACTORY_METRICS,
        medianLeadTimeMs: null,
        firstPassYield: null,
        orders: [{ ...FACTORY_METRICS.orders[0], leadTimeMs: null }],
      },
    })
    await screen.findByText('G-1')
    await user.click(await screen.findByRole('tab', { name: 'Factory' }))
    await screen.findByText('Ship the thing')

    expect(tileValue('Median lead time')).toBe('—')
    expect(tileValue('First-pass yield')).toBe('—')
    const row = screen.getByRole('row', { name: /Ship the thing/ })
    expect(row.textContent).toContain('—')
  })
}

function ledgerWindowsTests() {
  it('refetches with the chosen window', async () => {
    const user = userEvent.setup()
    mount()
    await screen.findByText('G-1')
    await user.click(await screen.findByRole('tab', { name: 'Factory' }))
    await screen.findByText('Ship the thing')
    await user.click(await screen.findByRole('radio', { name: 'All time' }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('foundry:factory.metrics', { window: 'all' })
    )
  })
}

describe('the reasons in the record', () => {
  it('renders a reason as markdown — an architect note is written that way', async () => {
    mount({
      entries: [
        {
          ...ENTRIES[0],
          actor: 'role:architect',
          action: 'order.redrafted',
          reason: 'split **U-2** out of `U-1`',
        },
      ],
      total: 1,
    })
    await screen.findByText('U-2')
    expect(screen.getByText('U-2').tagName).toBe('STRONG')
  })
})
