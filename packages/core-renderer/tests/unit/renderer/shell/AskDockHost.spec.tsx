import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, renderHook, screen } from '@testing-library/react'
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
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { useSessionStore } from '../../../../src/stores/session.store'
import type { TerminalSession } from '../../../../../core-shared/src/types/index'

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

/** Puts branch `projectId` on screen with its terminal `sessionId`, as a click in the sidebar does. */
function showBranch(projectId: string, sessionId: string): void {
  useWorkspaceStore.setState({ scratchActive: false, activeProjectId: projectId })
  useSessionStore.setState({
    sessions: new Map(),
    projectViews: new Map([[projectId, { activeSessionId: sessionId, terminalCounter: 1 }]]),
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
  showBranch('p1', 's1')
})

describe('AskDockHost — which ask it shows', () => {
  it('shows the ask of the session on screen, not an older one from another tab', () => {
    state.facts = [asking('s1', 'Push to origin?', 2), asking('other', 'Which team owns it?', 9)]
    render(<AskDockHost />)
    expect(screen.getByRole('region', { name: 'Push to origin?' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Which team owns it?' })).toBeNull()
  })

  it('leaves an agent tab to the dock above its own composer', () => {
    state.facts = [asking('s1', 'Push to origin?', 2)]
    useSessionStore.setState({
      sessions: new Map([['s1', { id: 's1', surface: 'agent' } as unknown as TerminalSession]]),
    })
    render(<AskDockHost />)
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('shows nothing when only another session asks', () => {
    state.facts = [asking('other', 'Which team owns it?', 9)]
    render(<AskDockHost />)
    expect(screen.queryByRole('region')).toBeNull()
  })
})

describe('AskDockHost — where no session is on screen', () => {
  it.each([
    ["Home's Today", () => {}],
    ['a task page', () => useDeskSelection.setState({ openThreadKey: 't1' })],
    ['Insights', () => useHomeView.setState({ view: 'insights' })],
  ])('shows nothing on %s', (_, show) => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    useExtensionRegistry.setState({ activeGlobalTabId: 'core.home' })
    show()
    render(<AskDockHost />)
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('shows nothing while Settings covers the stage', () => {
    state.facts = [asking('s1', 'Create BoardScreen.tsx?', 3)]
    useSettingsPanel.getState().open()
    render(<AskDockHost />)
    expect(screen.queryByRole('region')).toBeNull()
  })
})

describe('AskDockHost — no ask', () => {
  it('shows nothing when no ask is open', () => {
    render(<AskDockHost />)
    expect(screen.queryByRole('region')).toBeNull()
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
