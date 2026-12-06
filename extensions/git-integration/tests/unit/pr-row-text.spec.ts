import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { prRowText, type PrRowFacts } from '../../src/review/pr-row-text'

const NOW = new Date('2026-03-10T12:00:00Z')
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString()

function facts(overrides: Partial<PrRowFacts> = {}): PrRowFacts {
  return {
    author: 'octo-author',
    openedAt: daysAgo(66),
    ciStatus: 'passing',
    sessionStatus: 'not-started',
    viewedFileCount: 0,
    fileCount: 15,
    waitsOnYou: false,
    agentFindingCount: 0,
    ...overrides,
  }
}

const subText = (f: PrRowFacts) => prRowText(f).sub.map((part) => part.text)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('prRowText', () => {
  it('leads the sub line with the repository when one is given, then author and age', () => {
    expect(subText(facts({ repo: 'acme/widgets' }))).toEqual(['acme/widgets', 'octo-author', '66d'])
  })

  it('leaves the repository out when none is given', () => {
    expect(subText(facts())).toEqual(['octo-author', '66d'])
  })
})

describe('prRowText check state', () => {
  it.each([
    ['passing', 'ready', 'Checks pass'],
    ['failing', 'blocking', 'Checks failing'],
    ['pending', 'attention', 'Checks running'],
    ['none', 'neutral', 'No checks'],
  ] as const)('reads %s checks as a %s dot and "%s"', (ciStatus, state, label) => {
    expect(prRowText(facts({ ciStatus })).check).toEqual({ state, label })
  })
})

describe('prRowText lane and findings', () => {
  it.each([
    ['a teammate asked you', facts({ waitsOnYou: true, sessionStatus: 'in-progress' }), 'people'],
    ['your review is under way', facts({ sessionStatus: 'paused' }), 'you'],
    ['only the agent has findings', facts({ agentFindingCount: 2 }), 'agent'],
    ['nobody waits on it', facts(), null],
  ] as const)('gives the %s row the matching lane', (_case, input, lane) => {
    expect(prRowText(input).lane).toBe(lane)
  })

  it('counts agent findings, and gives none when there are none', () => {
    expect(prRowText(facts({ agentFindingCount: 2 })).findings).toBe('2 findings')
    expect(prRowText(facts({ agentFindingCount: 1 })).findings).toBe('1 finding')
    expect(prRowText(facts()).findings).toBeNull()
  })
})

describe('prRowText action', () => {
  it.each([
    ['a started review', facts({ sessionStatus: 'in-progress' }), 'Continue review'],
    ['a paused review', facts({ sessionStatus: 'paused' }), 'Continue review'],
    ['a review asked of you', facts({ waitsOnYou: true }), 'Start review'],
    ['a pull request nobody asked you about', facts(), 'Open'],
  ] as const)('labels the action of %s "%s"', (_case, input, action) => {
    expect(prRowText(input).action).toBe(action)
  })
})

describe('prRowText notes', () => {
  it('lists the states that need attention around the author and age', () => {
    const input = facts({
      state: 'merged',
      isDraft: true,
      conflicts: true,
      approvedBy: ['bo', 'cy'],
      sessionStatus: 'in-progress',
      viewedFileCount: 1,
      fileCount: 3,
      cloned: false,
    })
    expect(subText(input)).toEqual([
      'Merged',
      'Draft',
      'Conflicts',
      'octo-author',
      '66d',
      '2 approved',
      '1 of 3 viewed',
      'Not cloned, diff only',
    ])
  })
})

describe('prRowText note details', () => {
  it('names who approved in the approval note title', () => {
    const approval = prRowText(facts({ approvedBy: ['bo', 'cy'] })).sub.at(-1)
    expect(approval).toEqual({ text: '2 approved', title: 'Approved by: bo, cy' })
  })

  it('says what a re-review and a shared review add', () => {
    expect(subText(facts({ commitsSinceMyReview: 3, reviewerCount: 2 }))).toEqual([
      'octo-author',
      '66d',
      '3 commits since your review',
      'you are 1 of 2 reviewers',
    ])
  })
})

describe('prRowText review decision', () => {
  it.each([
    ['changes-requested', { text: 'changes requested', tone: 'warning' }],
    ['approved', { text: 'approved', tone: 'success' }],
    ['review-required', { text: 'waiting for review' }],
  ] as const)('words a %s decision on your own pull request', (reviewDecision, note) => {
    expect(prRowText(facts({ reviewDecision })).sub).toContainEqual(note)
  })

  it('counts unresolved threads only when changes were requested', () => {
    expect(subText(facts({ reviewDecision: 'changes-requested', unresolvedThreads: 2 }))).toContain(
      '2 unresolved threads'
    )
    expect(subText(facts({ reviewDecision: 'approved', unresolvedThreads: 2 }))).not.toContain(
      '2 unresolved threads'
    )
  })

  it('marks conflicts as a warning with its reason', () => {
    expect(prRowText(facts({ conflicts: true })).sub[0]).toEqual({
      text: 'Conflicts',
      tone: 'warning',
      title: 'This PR has merge conflicts',
    })
  })
})
