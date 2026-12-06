import { describe, it, expect } from 'vitest'
import {
  asksHiddenByRepo,
  countLineOf,
  filterInbox,
  inboxSections,
  inboxView,
  withKnownRepo,
} from '../../../../../src/components/sidebar/inbox'
import type { DeskAsk } from '../../../../../src/home/core-asks'
import { AUTO_SETTLE_AFTER_MS, type WorkMarks } from '../../../../../src/home/settle'
import type { WorkThread } from '../../../../../src/home/work-threads'
import type { TaskState } from '../../../../../src/home/task-state'

const NOW = 10 * AUTO_SETTLE_AFTER_MS

interface ThreadFixture {
  state?: TaskState
  lastActivity?: number
  startedAt?: number
  repoRoot?: string
  repoName?: string
  branch?: string
}

function threadOf(key: string, fixture: ThreadFixture = {}): WorkThread {
  const { state = 'running', lastActivity = NOW, startedAt = 0 } = fixture
  const lane = {
    repoRoot: fixture.repoRoot ?? '/repos/api',
    repoName: fixture.repoName ?? 'api',
    branch: fixture.branch ?? key,
  }
  return {
    key,
    title: `Title ${key}`,
    state,
    inboxState: state,
    lastActivity,
    startedAt,
    focus: false,
    lanes: [lane],
  } as unknown as WorkThread
}

const noMarks: WorkMarks = { settled: {}, pinned: {}, snoozed: {}, restored: {} }
const keysOf = (threads: readonly WorkThread[]) => threads.map((t) => t.key)

describe('inboxSections — order', () => {
  it('splits into Needs you, Running, Other work (pinned first) and settled', () => {
    const threads = [
      threadOf('plain-waiting', { state: 'waiting', startedAt: 5 }),
      threadOf('running', { startedAt: 3 }),
      threadOf('pinned-running', { startedAt: 1 }),
      threadOf('asking', { state: 'needs-you', startedAt: 2 }),
      threadOf('pinned-asking', { state: 'needs-you', startedAt: 6 }),
      threadOf('settled', { startedAt: 4 }),
    ]
    const marks = {
      ...noMarks,
      pinned: { 'pinned-running': 1, 'pinned-asking': 1 },
      settled: { settled: 1 },
    }
    const { needsYou, running, other, settled } = inboxSections(threads, marks, NOW)
    expect(keysOf(needsYou).sort()).toEqual(['asking', 'pinned-asking'])
    expect(keysOf(running)).toEqual(['running'])
    expect(keysOf(other)).toEqual(['pinned-running', 'plain-waiting'])
    expect(keysOf(settled)).toEqual(['settled'])
  })
})

describe('inboxSections — pinned and snoozed', () => {
  it('keeps a pinned thread in Other work even when it has been quiet for days', () => {
    const quiet = threadOf('quiet', { lastActivity: NOW - 3 * AUTO_SETTLE_AFTER_MS })
    const { other } = inboxSections([quiet], { ...noMarks, pinned: { quiet: 1 } }, NOW)
    expect(keysOf(other)).toEqual(['quiet'])
  })

  it('lists a snoozed thread as settled until its time, then back in Running', () => {
    const marks = { ...noMarks, snoozed: { later: NOW + 1000 } }
    expect(keysOf(inboxSections([threadOf('later')], marks, NOW).settled)).toEqual(['later'])
    expect(keysOf(inboxSections([threadOf('later')], marks, NOW + 1000).running)).toEqual(['later'])
  })
})

describe('countLineOf', () => {
  it('counts needs you, running and waiting by state, pinned work included', () => {
    const threads = [
      threadOf('a', { state: 'needs-you' }),
      threadOf('b'),
      threadOf('c'),
      threadOf('d', { state: 'waiting' }),
      threadOf('e', { state: 'quiet' }),
    ]
    const sections = inboxSections(threads, { ...noMarks, pinned: { c: 1 } }, NOW)
    expect(countLineOf(sections)).toBe('1 needs you · 2 running · 1 waiting')
  })

  it('leaves out a zero count', () => {
    const sections = inboxSections([threadOf('a', { state: 'waiting' })], noMarks, NOW)
    expect(countLineOf(sections)).toBe('1 waiting')
  })

  it('is empty when only needs you has work, which its heading already counts', () => {
    const sections = inboxSections([threadOf('a', { state: 'needs-you' })], noMarks, NOW)
    expect(countLineOf(sections)).toBe('')
  })
})

describe('inboxSections — auto-settle', () => {
  it('settles a thread after 24 hours with no activity, not a minute before', () => {
    const almost = threadOf('almost', { lastActivity: NOW - AUTO_SETTLE_AFTER_MS + 60_000 })
    const stale = threadOf('stale', { lastActivity: NOW - AUTO_SETTLE_AFTER_MS })
    const { running, settled } = inboxSections([almost, stale], noMarks, NOW)
    expect(keysOf(running)).toEqual(['almost'])
    expect(keysOf(settled)).toEqual(['stale'])
  })

  it('never settles an unanswered ask on its own', () => {
    const asking = threadOf('asking', { state: 'needs-you', lastActivity: 0 })
    expect(keysOf(inboxSections([asking], noMarks, NOW).needsYou)).toEqual(['asking'])
  })

  it('brings an auto-settled thread back when it does something', () => {
    const woke = threadOf('woke', { lastActivity: NOW - 1000 })
    expect(keysOf(inboxSections([woke], noMarks, NOW).running)).toEqual(['woke'])
  })
})

describe('filterInbox', () => {
  const threads = [
    threadOf('one', { repoRoot: '/repos/api', branch: 'fix-login' }),
    threadOf('two', { repoRoot: '/repos/web', branch: 'dark-mode' }),
  ]

  it('matches the text against title and branch', () => {
    expect(keysOf(filterInbox(threads, { text: 'login', repoRoot: null }))).toEqual(['one'])
    expect(keysOf(filterInbox(threads, { text: 'title two', repoRoot: null }))).toEqual(['two'])
  })

  it('keeps only the chosen repo', () => {
    expect(keysOf(filterInbox(threads, { text: '', repoRoot: '/repos/web' }))).toEqual(['two'])
    expect(keysOf(filterInbox(threads, { text: '', repoRoot: null }))).toEqual(['one', 'two'])
  })
})

describe('asksHiddenByRepo', () => {
  const asking = (key: string, repoRoot: string, repoName: string) =>
    threadOf(key, { state: 'needs-you', repoRoot, repoName, branch: key })

  it('counts the asks the repo filter hides, with the one repo they sit in', () => {
    const threads = [
      asking('a', '/repos/web', 'web'),
      asking('b', '/repos/web', 'web'),
      threadOf('quiet', { repoRoot: '/repos/web', repoName: 'web' }),
      asking('shown', '/repos/api', 'api'),
    ]
    expect(asksHiddenByRepo(threads, { text: '', repoRoot: '/repos/api' })).toEqual({
      count: 2,
      repoNames: ['web'],
    })
  })

  it('names each repo once when the hidden asks sit in more than one', () => {
    const threads = [asking('a', '/repos/web', 'web'), asking('b', '/repos/docs', 'docs')]
    const hidden = asksHiddenByRepo(threads, { text: '', repoRoot: '/repos/api' })
    expect(hidden).toEqual({ count: 2, repoNames: ['web', 'docs'] })
  })

  it('counts nothing when every repo is shown', () => {
    const threads = [asking('a', '/repos/web', 'web')]
    expect(asksHiddenByRepo(threads, { text: '', repoRoot: null }).count).toBe(0)
  })

  it('leaves out an ask the search text hides on its own', () => {
    const threads = [asking('login', '/repos/web', 'web'), asking('dark', '/repos/web', 'web')]
    const hidden = asksHiddenByRepo(threads, { text: 'login', repoRoot: '/repos/api' })
    expect(hidden).toEqual({ count: 1, repoNames: ['web'] })
  })
})

/** Work that is only a pull request of yours: no terminal and no stored task. */
const pullRequestOnly = (key: string) =>
  ({
    ...threadOf(key, { state: 'needs-you' }),
    inboxState: 'waiting',
    sessions: [],
    taskId: null,
    facets: [{ kind: 'pull-request', whoseMove: 'you', workKey: { tracker: 'linear', key } }],
  }) as unknown as WorkThread

/** The ask Git sends for a pull request whose checks fail. */
const failingCheckAsk = (key: string) =>
  ({ id: `fix:${key}`, kind: 'fix', workKey: { tracker: 'linear', key } }) as DeskAsk

describe('inboxView — pull requests reach the Inbox only when one fails', () => {
  it('leaves out work that is only an approved pull request', () => {
    expect(keysOf(inboxView([pullRequestOnly('approved')], []))).toEqual([])
  })

  it('keeps work that is only a Foundry order', () => {
    const order = {
      ...pullRequestOnly('order'),
      inboxState: 'quiet',
      facets: [
        { kind: 'order', whoseMove: 'others', workKey: { tracker: 'foundry', key: 'order' } },
      ],
    } as unknown as WorkThread
    expect(keysOf(inboxView([order], []))).toEqual(['order'])
  })

  it('keeps a pull request whose checks fail, as Needs you', () => {
    const [shown] = inboxView([pullRequestOnly('failing')], [failingCheckAsk('failing')])
    expect(shown.key).toBe('failing')
    expect(shown.state).toBe('needs-you')
  })

  it('keeps work with a terminal, in the state that leaves its pull request out', () => {
    const thread = {
      ...pullRequestOnly('mixed'),
      inboxState: 'running',
      sessions: [{ sessionId: 's1', state: 'working', isClosed: false }],
    } as unknown as WorkThread
    const [shown] = inboxView([thread], [])
    expect(shown.state).toBe('running')
  })
})

/** Work with one terminal, `s1`, whose agent is in the given live state. */
const terminalWork = (key: string, inboxState: TaskState) =>
  ({
    ...threadOf(key, { state: inboxState }),
    sessions: [{ sessionId: 's1', state: 'working', isClosed: false }],
    taskId: null,
    facets: [],
  }) as unknown as WorkThread

const coreAsk = (kind: DeskAsk['kind']) =>
  ({ id: `core:${kind}:s1`, kind, source: 'core', sessionId: 's1', workKey: null }) as DeskAsk

describe('inboxView — only a question makes work Needs you', () => {
  it('moves running work that asks into Needs you, and lists it once', () => {
    const shown = inboxView([terminalWork('api', 'running')], [coreAsk('answer')])
    const sections = inboxSections(shown, noMarks, NOW)
    expect(keysOf(sections.needsYou)).toEqual(['api'])
    expect(keysOf([...sections.running, ...sections.other])).toEqual([])
  })
})

describe('withKnownRepo', () => {
  const roots = ['/repos/api', '/repos/web']

  it('clears a repo root that is not one of the workspaces', () => {
    expect(withKnownRepo({ text: 'login', repoRoot: '/repos/gone' }, roots)).toEqual({
      text: 'login',
      repoRoot: null,
    })
  })

  it('returns the same filter when its repo root is a workspace', () => {
    const filter = { text: '', repoRoot: '/repos/web' }
    expect(withKnownRepo(filter, roots)).toBe(filter)
  })

  it('returns the same filter when it keeps every repo', () => {
    const filter = { text: 'login', repoRoot: null }
    expect(withKnownRepo(filter, roots)).toBe(filter)
  })
})
