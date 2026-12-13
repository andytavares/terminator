import { describe, it, expect } from 'vitest'
import {
  groupBySession,
  handoffsOfSessions,
  orderHandoffs,
  unfinishedAfter,
} from '../../../../../src/components/handoffs/handoff-order'
import { fact } from '../../sidebar/fixtures/facts'
import type { Handoff } from '../../../../../../core-shared/src/schemas/handoff.schema'
import type { SessionFacts } from '../../../../../src/sidebar/session-facts'
import { blockerNumberOf } from '../../../../../src/components/handoffs/use-handoff-queue'

const handoff = (id: string, createdAt: string, overrides: Partial<Handoff> = {}): Handoff => ({
  id,
  title: `Handoff ${id}`,
  why: 'The agent cannot do it from its terminal.',
  steps: [
    {
      action: 'Merge the PR',
      where: { kind: 'browser', url: 'https://example.test' },
      expect: 'Merged',
      ifNot: 'Tell the agent',
    },
  ],
  doneWhen: 'The PR is merged.',
  claudeSessionId: null,
  terminalId: null,
  projectDir: '/repos/storefront',
  workspaceName: 'storefront',
  branch: 'main',
  createdAt,
  status: 'open',
  doneAt: null,
  doneBy: null,
  ticked: [],
  ...overrides,
})

const ids = (handoffs: Handoff[]) => handoffs.map((h) => h.id)

describe('orderHandoffs', () => {
  it('lists open handoffs oldest first', () => {
    const order = orderHandoffs([
      handoff('merge-pr', '2026-12-12T10:00:00Z'),
      handoff('install-proxy', '2026-12-12T09:00:00Z'),
    ])
    expect(ids(order)).toEqual(['install-proxy', 'merge-pr'])
  })

  it('puts a handoff after the ones in its after chain, even when it is older', () => {
    const order = orderHandoffs([
      handoff('release', '2026-12-12T08:00:00Z', { after: ['merge-pr'] }),
      handoff('merge-pr', '2026-12-12T09:00:00Z', { after: ['install-proxy'] }),
      handoff('install-proxy', '2026-12-12T10:00:00Z'),
    ])
    expect(ids(order)).toEqual(['install-proxy', 'merge-pr', 'release'])
  })
})

describe('orderHandoffs, broken chains', () => {
  it('ignores an after id that is unknown or already done', () => {
    const order = orderHandoffs([
      handoff('release', '2026-12-12T08:00:00Z', { after: ['gone', 'approved'] }),
      handoff('approved', '2026-12-12T07:00:00Z', { status: 'done' }),
      handoff('merge-pr', '2026-12-12T09:00:00Z'),
    ])
    expect(ids(order)).toEqual(['release', 'merge-pr'])
  })

  it('breaks a cycle by age', () => {
    const order = orderHandoffs([
      handoff('merge-pr', '2026-12-12T09:00:00Z', { after: ['release'] }),
      handoff('release', '2026-12-12T08:00:00Z', { after: ['merge-pr'] }),
    ])
    expect(ids(order)).toEqual(['release', 'merge-pr'])
  })
})

describe('unfinishedAfter', () => {
  it('names the open handoffs a handoff still waits on', () => {
    const install = handoff('install-proxy', '2026-12-12T09:00:00Z', {
      title: 'Install iron-proxy',
    })
    const approved = handoff('approved', '2026-12-12T07:00:00Z', { status: 'done' })
    const merge = handoff('merge-pr', '2026-12-12T10:00:00Z', {
      after: ['install-proxy', 'approved', 'gone'],
    })
    expect(unfinishedAfter(merge, [install, approved, merge])).toEqual([install])
  })
})

describe('groupBySession', () => {
  it('groups handoffs by their session, in the order the groups first appear', () => {
    const groups = groupBySession([
      handoff('install-proxy', '1', { claudeSessionId: 'conv-1' }),
      handoff('shell-step', '2'),
      handoff('merge-pr', '3', { claudeSessionId: 'conv-1' }),
    ])
    expect(groups.map((g) => ids(g.handoffs))).toEqual([
      ['install-proxy', 'merge-pr'],
      ['shell-step'],
    ])
  })
})

describe('handoffsOfSessions', () => {
  const conversation = (sessionId: string) =>
    ({ agentId: 'claude', sessionId }) as SessionFacts['agent']

  it('keeps the handoffs filed from the session terminal or its Claude conversation, in order', () => {
    const builder = fact({ sessionId: 'term-1', agent: conversation('conv-1') })
    const kept = handoffsOfSessions(
      [
        handoff('from-terminal', '1', { terminalId: 'term-1' }),
        handoff('other-terminal', '2', { terminalId: 'term-2' }),
        handoff('from-conversation', '3', { claudeSessionId: 'conv-1' }),
        handoff('from-shell', '4'),
      ],
      [builder]
    )
    expect(ids(kept)).toEqual(['from-terminal', 'from-conversation'])
  })

  it('keeps no shell-filed handoff for a session with no agent', () => {
    const shell = fact({ sessionId: 'term-1', agent: null })
    expect(handoffsOfSessions([handoff('from-shell', '1')], [shell])).toEqual([])
  })
})

describe('blockerNumberOf', () => {
  it('numbers the handoff a waiting one is after, and drops it once that one is done', () => {
    const install = handoff('install', '2026-12-12T07:00:00.000Z')
    const seed = handoff('seed', '2026-12-12T08:00:00.000Z')
    const merge = handoff('merge', '2026-12-12T09:00:00.000Z', { after: ['seed'] })
    const all = [install, seed, merge]
    expect(blockerNumberOf(merge, all, orderHandoffs(all))).toBe(2)
    const seedDone = { ...seed, status: 'done' as const, doneAt: '2026-12-12T10:00:00.000Z' }
    const afterSeed = [install, seedDone, merge]
    expect(blockerNumberOf(merge, afterSeed, orderHandoffs(afterSeed))).toBeNull()
  })
})
