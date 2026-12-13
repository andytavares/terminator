import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HandoffsScreen } from '../../../../../src/components/handoffs/HandoffsScreen'
import { useHandoffsStore } from '../../../../../src/stores/handoffs.store'
import { useSessionStore } from '../../../../../src/stores/session.store'
import { useSessionRecordsStore } from '../../../../../src/stores/session-records.store'
import { resetStore } from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import type { Handoff } from '../../../../../../core-shared/src/schemas/handoff.schema'

const listRecords = vi.fn()

const handoff = (id: string, title: string, overrides: Partial<Handoff> = {}): Handoff => ({
  id,
  title,
  why: 'The agent cannot do it from its terminal.',
  steps: [
    {
      action: 'Open the PR',
      where: { kind: 'browser', url: 'https://example.test/pr/488' },
      expect: 'It opens',
      ifNot: 'Tell the agent',
    },
  ],
  doneWhen: 'The PR is merged.',
  claudeSessionId: null,
  terminalId: null,
  projectDir: '/repos/api-gateway',
  workspaceName: 'api-gateway',
  branch: 'rate-limits',
  createdAt: '2026-12-12T09:00:00.000Z',
  status: 'open',
  doneAt: null,
  doneBy: null,
  ticked: [],
  ...overrides,
})

const cardTitles = () =>
  screen.getAllByRole('article').map((card) => within(card).getAllByRole('button')[0].textContent)

beforeEach(() => {
  vi.clearAllMocks()
  listRecords.mockResolvedValue({ data: [] })
  installElectronApi({ sessionRecords: { list: listRecords } })
  resetStore(useHandoffsStore)
  resetStore(useSessionStore)
  resetStore(useSessionRecordsStore)
})

describe('HandoffsScreen', () => {
  it('lists open handoffs in the order to do them, with the count', () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('merge', 'Merge PR #488', {
          createdAt: '2026-12-12T08:00:00.000Z',
          after: ['install'],
        }),
        handoff('install', 'Install iron-proxy', { createdAt: '2026-12-12T09:00:00.000Z' }),
        handoff('old', 'Approve the token', { status: 'done', doneAt: '2026-12-12T07:00:00.000Z' }),
      ],
    })
    render(<HandoffsScreen />)
    expect(screen.getByText('2 open, in the order to do them')).toBeTruthy()
    expect(cardTitles()).toEqual([
      expect.stringContaining('Install iron-proxy'),
      expect.stringContaining('Merge PR #488'),
    ])
  })
})

describe('HandoffsScreen, Done', () => {
  it('shows the done handoffs with Reopen when Done is chosen', async () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('install', 'Install iron-proxy'),
        handoff('old', 'Approve the token', { status: 'done', doneAt: '2026-12-12T07:00:00.000Z' }),
      ],
    })
    render(<HandoffsScreen />)
    await userEvent.click(screen.getByRole('radio', { name: 'Done 1' }))
    expect(cardTitles()).toEqual([expect.stringContaining('Approve the token')])
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeTruthy()
  })
})

describe('HandoffsScreen, the focused handoff', () => {
  it('opens the first card when the focused handoff is done', () => {
    resetStore(useHandoffsStore, {
      focusedId: 'old',
      handoffs: [
        handoff('install', 'Install iron-proxy'),
        handoff('old', 'Approve the token', { status: 'done', doneAt: '2026-12-12T07:00:00.000Z' }),
      ],
    })
    render(<HandoffsScreen />)
    const [first] = screen.getAllByRole('article')
    expect(within(first).getAllByRole('button')[0].getAttribute('aria-expanded')).toBe('true')
  })

  it('forgets the focused handoff when the screen closes, so the next focus opens it', () => {
    resetStore(useHandoffsStore, {
      focusedId: 'install',
      handoffs: [handoff('install', 'Install')],
    })
    const { unmount } = render(<HandoffsScreen />)
    unmount()
    expect(useHandoffsStore.getState().focusedId).toBeNull()
  })

  it('says there is nothing to do when no handoff is open', () => {
    render(<HandoffsScreen />)
    expect(screen.getByText('Nothing to do. Agents put steps for you here.')).toBeTruthy()
  })
})

describe('HandoffsScreen, Done order', () => {
  it('lists the most recently done handoff first', async () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('old', 'Approve the token', { status: 'done', doneAt: '2026-12-12T07:00:00.000Z' }),
        handoff('new', 'Merge PR 487', { status: 'done', doneAt: '2026-12-12T08:00:00.000Z' }),
      ],
    })
    render(<HandoffsScreen />)
    await userEvent.click(screen.getByRole('radio', { name: 'Done 2' }))
    expect(cardTitles()).toEqual([
      expect.stringContaining('Merge PR 487'),
      expect.stringContaining('Approve the token'),
    ])
  })
})

describe('HandoffsScreen, By session', () => {
  it('groups the handoffs under their session, named by workspace and branch or else the folder', async () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('install', 'Install iron-proxy', { claudeSessionId: 'claude-1' }),
        handoff('seed', 'Run the seed script', {
          projectDir: '/repos/storefront',
          workspaceName: null,
          branch: null,
        }),
      ],
    })
    render(<HandoffsScreen />)
    await userEvent.click(screen.getByRole('radio', { name: 'By session' }))
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(headings).toEqual(['api-gateway · rate-limits', '/repos/storefront'])
  })
})
