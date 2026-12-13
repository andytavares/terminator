import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fact } from '../../sidebar/fixtures/facts'
import { resetStore } from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import type { Handoff } from '../../../../../../core-shared/src/schemas/handoff.schema'
import type { SessionFacts } from '../../../../../src/sidebar/session-facts'

const state = vi.hoisted(() => ({ facts: [] as SessionFacts[] }))

vi.mock('../../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => state.facts,
}))

import { HandoffBar } from '../../../../../src/components/handoffs/HandoffBar'
import { useHandoffsStore } from '../../../../../src/stores/handoffs.store'

const handoff = (id: string, title: string, overrides: Partial<Handoff> = {}): Handoff => ({
  id,
  title,
  why: 'The agent cannot do it from its terminal.',
  steps: [
    {
      action: 'Run the seed script',
      where: { kind: 'mac-terminal', folder: '~/repos/storefront' },
      command: 'npm run seed',
      expect: 'It prints Seeded',
      ifNot: 'Tell the agent',
    },
  ],
  doneWhen: 'The data is seeded.',
  claudeSessionId: null,
  terminalId: 'term-1',
  projectDir: '/repos/storefront',
  workspaceName: 'storefront',
  branch: 'main',
  createdAt: '2026-12-12T09:00:00.000Z',
  status: 'open',
  doneAt: null,
  doneBy: null,
  ticked: [],
  ...overrides,
})

beforeEach(() => {
  state.facts = [fact({ sessionId: 'term-1', name: 'Terminal 1' })]
  resetStore(useHandoffsStore)
})

describe('HandoffBar', () => {
  it('draws nothing when the session has no open handoff', () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('done', 'Approve the token', { status: 'done' }),
        handoff('elsewhere', 'Merge PR #12', { terminalId: 'term-2' }),
      ],
    })
    const { container } = render(<HandoffBar sessionId="term-1" />)
    expect(container.innerHTML).toBe('')
  })

  it('counts the open handoffs and names the next one and the one after it', () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('merge', 'Merge PR #491', { after: ['seed'], createdAt: '2026-12-12T08:00:00Z' }),
        handoff('seed', 'Run the seed script', { createdAt: '2026-12-12T09:00:00Z' }),
      ],
    })
    render(<HandoffBar sessionId="term-1" />)
    expect(screen.getByText('2 handoffs from this session')).toBeTruthy()
    expect(screen.getByText('Run the seed script · after it: Merge PR #491')).toBeTruthy()
  })

  it('names only the next one, in the singular, when there is one', () => {
    resetStore(useHandoffsStore, { handoffs: [handoff('seed', 'Run the seed script')] })
    render(<HandoffBar sessionId="term-1" />)
    expect(screen.getByText('1 handoff from this session')).toBeTruthy()
    expect(screen.getByText('Run the seed script')).toBeTruthy()
  })
})

describe('HandoffBar, Show and Hide', () => {
  it('opens the reader of each handoff with Show and folds them with Hide', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('seed', 'Run the seed script', { createdAt: '2026-12-12T08:00:00Z' }),
        handoff('merge', 'Merge PR #491', { createdAt: '2026-12-12T09:00:00Z' }),
      ],
    })
    render(<HandoffBar sessionId="term-1" />)
    expect(screen.queryByRole('article')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getAllByRole('article').map((card) => card.getAttribute('aria-label'))).toEqual([
      'Run the seed script',
      'Merge PR #491',
    ])
    expect(screen.getAllByText('Done when The data is seeded.')).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Hide' }))
    expect(screen.queryByRole('article')).toBeNull()
  })
})

describe('HandoffBar, Mark done', () => {
  it('marks the handoff done from its reader', async () => {
    const user = userEvent.setup()
    const complete = vi.fn()
    installElectronApi({ handoffs: { complete } })
    resetStore(useHandoffsStore, { handoffs: [handoff('seed', 'Run the seed script')] })
    render(<HandoffBar sessionId="term-1" />)
    await user.click(screen.getByRole('button', { name: 'Show' }))
    await user.click(screen.getByRole('button', { name: /^Mark done/ }))
    expect(complete).toHaveBeenCalledWith({ id: 'seed' })
  })
})
