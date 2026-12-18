import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fact } from '../sidebar/fixtures/facts'
import { resetStore } from '../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import type { SessionFacts } from '../../../../src/sidebar/session-facts'
import { AskDockHost, answersOf } from '../../../../src/shell/AskDockHost'
import { coreAsksFrom } from '../../../../src/home/core-asks'
import { useKeyboardShortcuts } from '../../../../src/hooks/useKeyboardShortcuts'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { useHomeFeedStore } from '../../../../src/stores/home-feed.store'
import { useDismissalsStore } from '../../../../src/home/dismissals'
import { useDeskSelection } from '../../../../src/components/home/desk-selection'
import { useHomeView } from '../../../../src/components/home/home-view'
import { useSettingsPanel } from '../../../../src/stores/settings-panel.store'

const state = vi.hoisted(() => ({ facts: [] as SessionFacts[] }))
const answerChoice = vi.hoisted(() => vi.fn(() => true))
vi.mock('../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => state.facts,
  useIssueTitles: () => new Map(),
}))
vi.mock('../../../../src/components/home/useWorkThreads', () => ({
  useWorkThreads: () => ({ threads: [], settledThreads: [], allThreads: [], groups: [] }),
}))
vi.mock('../../../../src/terminal/session-controller', () => ({ answerChoice }))
vi.mock('../../../../src/hooks/useTerminalSession', () => ({
  useTerminalSession: () => ({ createSession: vi.fn(), splitSession: vi.fn() }),
}))

const NOW = Date.now()

/** A session waiting on a numbered choice, asked `minutesAgo` minutes ago. */
function asking(sessionId: string, question: string, minutesAgo: number): SessionFacts {
  return fact({
    sessionId,
    state: 'awaiting-input',
    lastActivityAt: NOW - minutesAgo * 60_000,
    choicePrompt: {
      question,
      options: [
        { number: 1, label: 'Yes' },
        { number: 2, label: 'Yes, allow edits' },
        { number: 3, label: 'No' },
      ],
    } as SessionFacts['choicePrompt'],
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
  localStorage.clear()
  state.facts = []
  installElectronApi({ terminal: { input: vi.fn() } })
  useHomeFeedStore.setState({ asks: [], facets: [], measures: [], focus: [] })
  useDismissalsStore.setState({ entries: {} })
  resetStore(useExtensionRegistry)
  useDeskSelection.setState({ openThreadKey: null })
  useHomeView.setState({ view: 'desk' })
  useSettingsPanel.getState().close()
})

describe('AskDockHost — which ask it shows', () => {
  it('shows the oldest open ask, and counts the rest as "+N more"', () => {
    state.facts = [
      asking('newer', 'Push to origin?', 2),
      asking('older', 'Create BoardScreen.tsx?', 9),
    ]
    render(<AskDockHost />)
    expect(screen.getByRole('region', { name: 'Create BoardScreen.tsx?' })).toBeTruthy()
    expect(screen.getByText('+1 more')).toBeTruthy()
  })

  it('shows no dock on Home, which shows its own ask sheet', () => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    useExtensionRegistry.setState({ activeGlobalTabId: 'core.home' })
    render(<AskDockHost />)
    expect(screen.queryByRole('region', { name: 'Create BoardScreen.tsx?' })).toBeNull()
  })

  it.each([
    ['a task page is open', () => useDeskSelection.setState({ openThreadKey: 't1' })],
    ['Insights is shown', () => useHomeView.setState({ view: 'insights' })],
  ])('shows the dock on Home while %s, since Today and its asks are not', (_, show) => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    useExtensionRegistry.setState({ activeGlobalTabId: 'core.home' })
    show()
    render(<AskDockHost />)
    expect(screen.getByRole('region', { name: 'Create BoardScreen.tsx?' })).toBeTruthy()
  })
})

describe('AskDockHost — no ask', () => {
  it('shows nothing when no ask is open', () => {
    render(<AskDockHost />)
    expect(screen.queryByRole('region')).toBeNull()
  })
})

describe('AskDockHost — over Settings', () => {
  it('moves the dock from the hidden stage to the foot of Settings', () => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    useSettingsPanel.getState().open()
    render(
      <>
        <div data-testid="stage">
          <AskDockHost />
        </div>
        <div data-testid="settings">
          <AskDockHost overSettings />
        </div>
      </>
    )
    expect(within(screen.getByTestId('stage')).queryByRole('region')).toBeNull()
    expect(screen.getByRole('region', { name: 'Create BoardScreen.tsx?' })).toBeTruthy()
  })

  it('answers a number once, from the dock that shows', async () => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    useSettingsPanel.getState().open()
    render(
      <>
        <AskDockHost />
        <AskDockHost overSettings />
      </>
    )
    await userEvent.keyboard('2')
    expect(answerChoice).toHaveBeenCalledTimes(1)
  })
})

describe('AskDockHost — number keys', () => {
  it('answers option 2 when 2 is pressed outside any field', async () => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    render(<AskDockHost />)
    await userEvent.keyboard('2')
    expect(answerChoice).toHaveBeenCalledWith('s1', 2)
  })

  it('leaves a number typed in a text field to the field', async () => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    render(
      <>
        <input aria-label="Search" />
        <AskDockHost />
      </>
    )
    await userEvent.click(screen.getByRole('textbox', { name: 'Search' }))
    await userEvent.keyboard('2')
    expect(answerChoice).not.toHaveBeenCalled()
  })
})

describe('AskDockHost — number keys others own', () => {
  it('leaves a number pressed in an open dialog to the dialog', async () => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    render(
      <>
        <dialog open aria-label="Remove branch">
          <button type="button">Remove</button>
        </dialog>
        <AskDockHost />
      </>
    )
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await userEvent.keyboard('2')
    expect(answerChoice).not.toHaveBeenCalled()
  })

  it('leaves ⌘2 to the workspace switch', async () => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    render(<AskDockHost />)
    await userEvent.keyboard('{Meta>}2{/Meta}')
    expect(answerChoice).not.toHaveBeenCalled()
  })
})

describe('AskDockHost — ⌘⇧A', () => {
  it('focuses the dock when an ask with answers is open', async () => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    render(<AskDockHost />)
    renderHook(() => useKeyboardShortcuts())
    await userEvent.keyboard('{Meta>}{Shift>}A{/Shift}{/Meta}')
    expect(screen.getByRole('region', { name: 'Create BoardScreen.tsx?' }).matches(':focus')).toBe(
      true
    )
  })
})

describe('answersOf: what each answer key says', () => {
  it('carries the option description for the key to show on hover', () => {
    const [ask] = coreAsksFrom(
      [
        fact({
          state: 'awaiting-input',
          askMessage: 'Tea?',
          askOptions: [{ label: 'Yes', description: 'You like tea.' }],
          choicePrompt: { question: 'Tea?', options: [{ number: 1, label: 'Yes You like tea.' }] },
        }),
      ],
      new Map()
    )
    expect(answersOf(ask)).toEqual([{ number: 1, label: 'Yes', description: 'You like tea.' }])
  })
})
