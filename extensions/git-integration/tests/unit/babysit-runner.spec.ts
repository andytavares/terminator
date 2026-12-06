import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { ExtensionAPI } from '@terminator/extension-sdk'
import { partialFake } from '../../../../packages/test-support/src/fakes'
import { eventually } from '../../../../packages/test-support/src/eventually'
import {
  BABYSIT_POLL_MS,
  createBabysit,
  type BabysitReads,
  type BabysitStore,
} from '../../src/home/babysit-runner'
import type { BabysitFacts, BabysitState } from '../../src/home/babysit'
import type { PrWatchReads } from '../../src/home/pr-watch'
import { createPrWatch, type WatchStore } from '../../src/home/pr-watch-runner'
import { dashboardPrFixture } from './support/dashboard-pr'
import { bindShellToAnswers } from './support/shell'

const SESSION = 'live-1'
const CWD = '/work/widgets-login'
const KEY = 'babysit:acme/widgets#275'
const passed = { name: 'unit', state: 'passed' as const }
const running = { name: 'E2E', state: 'running' as const }
const failed = {
  name: 'E2E',
  state: 'failed' as const,
  detailsUrl: 'https://github.com/acme/widgets/actions/runs/987/job/4',
}

function factsOf(overrides: Partial<BabysitFacts> = {}): BabysitFacts {
  return {
    repo: 'acme/widgets',
    number: 275,
    state: 'open',
    isDraft: false,
    mergeStateStatus: 'clean',
    changesRequested: false,
    checks: [passed],
    threads: [],
    comments: [],
    ...overrides,
  }
}

/** The SDK's agent calls babysit uses; the listeners it registers are kept to fire by hand. */
function fakeAgents() {
  const listeners = {
    babysit: [] as Array<(change: { sessionId: string; cwd: string; on: boolean }) => void>,
    idle: new Map<string, () => void>(),
    end: new Map<string, () => void>(),
  }
  const agents = {
    onBabysit: vi.fn((listener: (typeof listeners.babysit)[number]) => {
      listeners.babysit.push(listener)
      return () => undefined
    }),
    onEnd: vi.fn((sessionId: string, listener: () => void) => {
      listeners.end.set(sessionId, listener)
      return () => listeners.end.delete(sessionId)
    }),
    onIdle: vi.fn((sessionId: string, listener: () => void) => {
      listeners.idle.set(sessionId, listener)
      return () => listeners.idle.delete(sessionId)
    }),
    setBabysitStatus: vi.fn(),
    prompt: vi.fn(async () => ({ stopReason: 'end_turn' })),
  }
  return { agents, listeners }
}

function memoryStore() {
  const saved = new Map<string, BabysitState>()
  const store: BabysitStore = {
    get: async (key) => saved.get(key),
    set: async (key, state) => void saved.set(key, state),
    delete: async (key) => void saved.delete(key),
  }
  return { saved, store }
}

function setup(initial: BabysitFacts | null = factsOf()) {
  const { agents, listeners } = fakeAgents()
  const api = partialFake<ExtensionAPI>({
    agents: partialFake<ExtensionAPI['agents']>(agents),
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  })
  const { saved, store } = memoryStore()
  const pr = { facts: initial }
  const reads: BabysitReads = {
    viewer: async () => 'andrew',
    pullRequestIn: vi.fn(async () => pr.facts),
    failedLog: async () => 'line 1\nAssertionError: expected 1 to be 2',
  }
  const babysit = createBabysit({ api, store, reads })
  const turn = (on: boolean) =>
    listeners.babysit.forEach((l) => l({ sessionId: SESSION, cwd: CWD, on }))
  const idle = () => listeners.idle.get(SESSION)?.()
  const end = () => listeners.end.get(SESSION)?.()
  const lastStatus = () => agents.setBabysitStatus.mock.calls.at(-1)
  const statusIs = (status: string | null) =>
    eventually(() => expect(lastStatus()).toEqual([SESSION, status]))
  const prompts = () => agents.prompt.mock.calls as unknown as Array<[string, string]>
  return { babysit, api, agents, pr, reads, saved, turn, idle, end, statusIs, prompts }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('turning babysit on', () => {
  it('judges at once and prompts the session with every item', async () => {
    const { turn, statusIs, prompts } = setup(factsOf({ checks: [failed] }))
    turn(true)
    await statusIs('Working on 1 items')
    expect(prompts()).toHaveLength(1)
    const [sessionId, text] = prompts()[0]
    expect(sessionId).toBe(SESSION)
    expect(text).toContain('Sent by Terminator · pull request #275 · babysit round 1')
    expect(text).toContain('AssertionError: expected 1 to be 2')
  })

  it('sends nothing and stops reading when the pull request is ready', async () => {
    const { turn, statusIs, prompts, reads } = setup()
    turn(true)
    await statusIs('Ready to merge')
    await vi.advanceTimersByTimeAsync(BABYSIT_POLL_MS * 3)
    expect(prompts()).toHaveLength(0)
    expect(reads.pullRequestIn).toHaveBeenCalledTimes(1)
  })

  it('says so when the branch has no pull request', async () => {
    const { turn, statusIs, prompts } = setup(null)
    turn(true)
    await statusIs('No pull request for this branch')
    expect(prompts()).toHaveLength(0)
  })
})

describe('the session going idle', () => {
  it('judges again and acts on what changed', async () => {
    const { turn, idle, pr, statusIs, prompts } = setup()
    turn(true)
    await statusIs('Ready to merge')
    pr.facts = factsOf({ checks: [failed] })
    idle()
    await statusIs('Working on 1 items')
    expect(prompts()).toHaveLength(1)
  })
})

describe('running checks', () => {
  it('waits, reads again after the poll interval, then acts', async () => {
    const { turn, pr, statusIs, prompts } = setup(factsOf({ checks: [passed, running] }))
    turn(true)
    await statusIs('Waiting on 1 checks')
    pr.facts = factsOf({ checks: [passed, failed] })
    await vi.advanceTimersByTimeAsync(BABYSIT_POLL_MS)
    await statusIs('Working on 1 items')
    expect(prompts()).toHaveLength(1)
  })
})

describe('turning babysit off', () => {
  it('clears the status and stops polling', async () => {
    const { turn, pr, statusIs, prompts, reads } = setup(factsOf({ checks: [running] }))
    turn(true)
    await statusIs('Waiting on 1 checks')
    turn(false)
    pr.facts = factsOf({ checks: [failed] })
    await vi.advanceTimersByTimeAsync(BABYSIT_POLL_MS * 3)
    await statusIs(null)
    expect(reads.pullRequestIn).toHaveBeenCalledTimes(1)
    expect(prompts()).toHaveLength(0)
  })
})

describe('a session that ends', () => {
  it('stops polling', async () => {
    const { turn, end, statusIs, reads } = setup(factsOf({ checks: [running] }))
    turn(true)
    await statusIs('Waiting on 1 checks')
    end()
    await vi.advanceTimersByTimeAsync(BABYSIT_POLL_MS * 3)
    expect(reads.pullRequestIn).toHaveBeenCalledTimes(1)
  })
})

describe('a pull request that merged', () => {
  it('clears the status and deletes its state', async () => {
    const { turn, idle, pr, statusIs, saved } = setup()
    turn(true)
    await statusIs('Ready to merge')
    expect(saved.has(KEY)).toBe(true)
    pr.facts = factsOf({ state: 'merged' })
    idle()
    await statusIs(null)
    expect(saved.has(KEY)).toBe(false)
  })
})

/** Goes idle `count` times, each after the round before it was sent. */
async function idleRounds(context: ReturnType<typeof setup>, count: number) {
  for (let round = 1; round <= count; round++) {
    context.idle()
    await eventually(() => expect(context.saved.get(KEY)?.rounds).toBe(round + 1))
  }
}

describe('the round limit', () => {
  it('stops sending after 30 rounds and says it needs the operator', async () => {
    const context = setup(factsOf({ checks: [failed] }))
    context.turn(true)
    await context.statusIs('Working on 1 items')
    await idleRounds(context, 29)
    context.idle()
    await context.statusIs('Stopped after 30 rounds — needs you')
    expect(context.prompts()).toHaveLength(30)
    expect(context.prompts().at(-1)?.[1]).toContain('babysit round 30')
  })
})

/** The ADR 142 watch beside babysit, on one fake api whose live agent is the babysat session. */
function watchBeside(context: ReturnType<typeof setup>) {
  bindShellToAnswers(() => `worktree ${CWD}\nHEAD bbb\nbranch refs/heads/feat/login\n`)
  const api = partialFake<ExtensionAPI>({
    agents: partialFake<ExtensionAPI['agents']>({
      ...context.agents,
      sessionsIn: vi.fn(async () => ({ live: [SESSION], resumable: null })),
      onEnd: vi.fn(() => () => undefined),
    }),
    settings: partialFake<ExtensionAPI['settings']>({ get: (() => true) as never }),
    usage: { record: vi.fn() },
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  })
  const store: WatchStore = {
    get: async () => undefined,
    set: async () => undefined,
    delete: async () => undefined,
  }
  const watch = createPrWatch({ api, store, onNotes: vi.fn(), handOff: context.babysit.handOff })
  const reads: PrWatchReads = {
    viewer: async () => 'andrew',
    comments: async () => [],
    failedLog: async () => 'line 1\nAssertionError: expected 1 to be 2',
  }
  return (checks: BabysitFacts['checks']) =>
    watch.onDashboard([dashboardPrFixture({ checks })], reads)
}

describe('a pull request event while babysit is on', () => {
  it('prompts the babysat session once, from babysit, not from the watch', async () => {
    const context = setup()
    const feed = watchBeside(context)
    context.turn(true)
    await context.statusIs('Ready to merge')
    context.pr.facts = factsOf({ checks: [failed] })
    await feed([passed])
    await feed([failed])
    await context.statusIs('Working on 1 items')
    expect(context.prompts()).toHaveLength(1)
    expect(context.prompts()[0][1]).toContain('babysit round 1')
  })
})

describe('a read that fails', () => {
  it('logs a warning and sends nothing', async () => {
    const { turn, api, reads, prompts } = setup()
    vi.mocked(reads.pullRequestIn).mockRejectedValueOnce(new Error('gh: HTTP 502'))
    turn(true)
    await eventually(() =>
      expect(api.log.warn).toHaveBeenCalledWith(
        `home: babysit failed for session ${SESSION}: Error: gh: HTTP 502`
      )
    )
    expect(prompts()).toHaveLength(0)
  })
})
