import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fact } from '../sidebar/fixtures/facts'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import type { SessionFacts } from '../../../../src/sidebar/session-facts'
import { NotificationPanel } from '../../../../src/components/NotificationPanel'
import { useNotificationStore } from '../../../../src/stores/notification.store'
import { useHomeFeedStore } from '../../../../src/stores/home-feed.store'
import { useDismissalsStore } from '../../../../src/home/dismissals'

// An agent's open question sits under Needs you with its answers, so it is answered from Alerts.

const state = vi.hoisted(() => ({ facts: [] as SessionFacts[] }))
const revealSession = vi.hoisted(() => vi.fn())
const answerChoice = vi.hoisted(() => vi.fn(() => true))
vi.mock('../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => state.facts,
  useIssueTitles: () => new Map(),
}))
vi.mock('../../../../src/components/home/useWorkThreads', () => ({
  useWorkThreads: () => ({ threads: [], settledThreads: [], allThreads: [], groups: [] }),
}))
vi.mock('../../../../src/terminal/session-controller', () => ({ answerChoice }))
vi.mock('../../../../src/terminal/navigate-to-session', () => ({ revealSession }))
vi.mock('../../../../src/usage/record', () => ({ recordUse: vi.fn() }))

const asking = (question: string): SessionFacts =>
  fact({
    sessionId: 's1',
    state: 'awaiting-input',
    lastActivityAt: Date.now() - 60_000,
    choicePrompt: {
      question,
      options: [
        { number: 1, label: 'Yes' },
        { number: 2, label: 'No' },
      ],
    } as SessionFacts['choicePrompt'],
  })

beforeEach(() => {
  vi.clearAllMocks()
  state.facts = [asking('Create BoardScreen.tsx?')]
  installElectronApi({ terminal: { input: vi.fn() }, notifications: { triggerAction: vi.fn() } })
  useHomeFeedStore.setState({ asks: [], facets: [], measures: [], focus: [] })
  useDismissalsStore.setState({ entries: {} })
  useNotificationStore.setState({ notifications: [], panelOpen: true, unreadCount: 0 })
})

describe('NotificationPanel — an agent ask', () => {
  it('sits under Needs you with a key for each answer', () => {
    render(<NotificationPanel />)
    const needsYou = screen.getByRole('group', { name: 'Needs you' })
    expect(within(needsYou).getByText('Create BoardScreen.tsx?')).toBeTruthy()
    expect(within(needsYou).getByRole('button', { name: '1 Yes' })).toBeTruthy()
    expect(within(needsYou).getByRole('button', { name: '2 No' })).toBeTruthy()
  })

  it('answers from the panel', async () => {
    render(<NotificationPanel />)
    await userEvent.click(screen.getByRole('button', { name: '2 No' }))
    expect(answerChoice).toHaveBeenCalledWith('s1', 2)
    expect(revealSession).not.toHaveBeenCalled()
    expect(useNotificationStore.getState().panelOpen).toBe(true)
  })

  it('opens the session from its row, with no Open button of its own', async () => {
    render(<NotificationPanel />)
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^Create BoardScreen.tsx\?/ }))
    expect(revealSession).toHaveBeenCalledWith('s1')
    expect(useNotificationStore.getState().panelOpen).toBe(false)
  })
})
