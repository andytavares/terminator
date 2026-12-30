import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockElectronAPI = {
  terminal: {
    create: vi.fn(),
    close: vi.fn(),
  },
  agents: {
    close: vi.fn(),
  },
}

beforeEach(() => {
  vi.stubGlobal('window', { electronAPI: mockElectronAPI })
})

import { useNavigationStore } from '../../../../src/stores/navigation.store'
import { useSessionStore, type NewSessionRequest } from '../../../../src/stores/session.store'
import type { TerminalSession } from '../../../../../core-shared/src/types/index'
import type { TerminalInstance } from '../../../../src/components/terminal/TerminalSession'
import { partialFake } from '../../../../../test-support/src/fakes'
import { leafIds } from '../../../../src/utils/pane-tree'
import { sessionState } from '../../../../../test-support/src/store-state'

function makeSession(overrides: Partial<TerminalSession> = {}): TerminalSession {
  return {
    id: 'sess-1',
    projectId: 'proj-1',
    tabTitle: 'Shell',
    status: 'active',
    type: 'human',
    scrollbackLimit: 10000,
    createdAt: new Date().toISOString(),
    lastActivityAt: 0,
    agentState: 'idle',
    ...overrides,
  }
}

/** A shell in proj-1, with whatever a spec changes. */
function shellRequest(overrides: Partial<NewSessionRequest> = {}): NewSessionRequest {
  return {
    projectId: 'proj-1',
    type: 'human',
    title: 'Shell',
    cwd: '/home',
    scrollbackLimit: 10000,
    ...overrides,
  }
}

function resetStore() {
  useSessionStore.setState({
    sessions: new Map(),
    terminalInstances: new Map(),
    projectViews: new Map(),
  })
}

/** The hooks every "useSessionStore" describe registers. */
function setUpUseSessionStore(): void {
  beforeEach(() => {
    vi.clearAllMocks()
    resetStore()
  })
}

describe('useSessionStore — dropProjectSessions', () => {
  setUpUseSessionStore()

  it("removes the deleted project's tabs and disposes their terminals, leaving others", () => {
    const dispose = vi.fn()
    useSessionStore.setState({
      sessions: new Map([
        ['a', makeSession({ id: 'a', projectId: 'gone' })],
        ['b', makeSession({ id: 'b', projectId: 'kept' })],
      ]),
      terminalInstances: new Map([['a', partialFake<TerminalInstance>({ dispose })]]),
    })
    useSessionStore.getState().dropProjectSessions('gone')
    expect([...useSessionStore.getState().sessions.keys()]).toEqual(['b'])
    expect(useSessionStore.getState().terminalInstances.has('a')).toBe(false)
    expect(dispose).toHaveBeenCalled()
    expect(mockElectronAPI.terminal.close).not.toHaveBeenCalled()
  })
})

describe('useSessionStore — createSession', () => {
  setUpUseSessionStore()

  it('keeps the shell the main process spawned', async () => {
    mockElectronAPI.terminal.create.mockResolvedValue({
      sessionId: 'sess-sh',
      shell: '/bin/fish',
    })
    await useSessionStore.getState().createSession(shellRequest())
    expect(useSessionStore.getState().sessions.get('sess-sh')?.shell).toBe('/bin/fish')
  })

  it('creates a session and stores it', async () => {
    mockElectronAPI.terminal.create.mockResolvedValue({ sessionId: 'sess-1' })
    const id = await useSessionStore.getState().createSession(shellRequest())
    expect(id).toBe('sess-1')
    const session = useSessionStore.getState().sessions.get('sess-1')
    expect(session).toMatchObject({
      id: 'sess-1',
      projectId: 'proj-1',
      tabTitle: 'Shell',
      status: 'active',
      type: 'human',
      scrollbackLimit: 10000,
    })
  })
})

describe('useSessionStore — createSession — throws when terminal.create returns an error', () => {
  setUpUseSessionStore()

  it('throws when terminal.create returns an error', async () => {
    mockElectronAPI.terminal.create.mockResolvedValue({ error: 'FAILED' })
    await expect(useSessionStore.getState().createSession(shellRequest())).rejects.toThrow('FAILED')
  })

  // The code names the failure; only the message names the folder, and the
  // folder is the entire answer to "why did my terminal not open".
  it('throws the message when the error carries one', async () => {
    mockElectronAPI.terminal.create.mockResolvedValue({
      error: 'CWD_MISSING',
      message: 'That folder no longer exists: /repo/.worktrees/removed',
    })
    await expect(
      useSessionStore.getState().createSession(shellRequest({ cwd: '/gone' }))
    ).rejects.toThrow('That folder no longer exists: /repo/.worktrees/removed')
  })

  it('auto-numbers title as "Terminal 1" when empty title given', async () => {
    mockElectronAPI.terminal.create.mockResolvedValue({ sessionId: 'sess-1' })
    await useSessionStore.getState().createSession(shellRequest({ title: '' }))
    const session = useSessionStore.getState().sessions.get('sess-1')
    expect(session?.tabTitle).toBe('Terminal 1')
  })
})

describe('useSessionStore — createSession — increments counter per project for subsequent empty-title sessions', () => {
  setUpUseSessionStore()

  it('increments counter per project for subsequent empty-title sessions', async () => {
    mockElectronAPI.terminal.create
      .mockResolvedValueOnce({ sessionId: 'sess-1' })
      .mockResolvedValueOnce({ sessionId: 'sess-2' })
    await useSessionStore.getState().createSession(shellRequest({ title: '' }))
    await useSessionStore.getState().createSession(shellRequest({ title: '' }))
    expect(useSessionStore.getState().sessions.get('sess-1')?.tabTitle).toBe('Terminal 1')
    expect(useSessionStore.getState().sessions.get('sess-2')?.tabTitle).toBe('Terminal 2')
  })
})

describe('useSessionStore — renameSession', () => {
  setUpUseSessionStore()

  it('updates tabTitle of existing session', () => {
    const session = makeSession({ id: 'sess-1', tabTitle: 'Shell' })
    useSessionStore.setState({ sessions: new Map([['sess-1', session]]) })
    useSessionStore.getState().renameSession('sess-1', 'My Custom Name')
    expect(useSessionStore.getState().sessions.get('sess-1')?.tabTitle).toBe('My Custom Name')
  })

  it('is a no-op for unknown session id', () => {
    const before = useSessionStore.getState().sessions
    useSessionStore.getState().renameSession('nonexistent', 'Title')
    expect(useSessionStore.getState().sessions).toBe(before)
  })
})

const namedTab = () => useSessionStore.getState().sessions.get('sess-1')
const seedTab = (patch: Partial<TerminalSession>) =>
  useSessionStore.setState({ sessions: new Map([['sess-1', makeSession(patch)]]) })

describe('useSessionStore — nameAutomatically names a tab nobody named', () => {
  setUpUseSessionStore()

  it('names a tab that still has its Terminal N name, keeping the link it came from', () => {
    seedTab({ tabTitle: 'Terminal 3' })
    const link = { title: 'Add rate limits', url: 'https://github.com/acme/api/pull/490' }
    useSessionStore.getState().nameAutomatically('sess-1', 'PR #490', link)
    expect(namedTab()).toMatchObject({
      tabTitle: 'PR #490',
      titleSource: 'automatic',
      titleLink: link,
    })
  })

  it('names a new chat tab that is still called Chat', () => {
    seedTab({ tabTitle: 'Chat' })
    useSessionStore.getState().nameAutomatically('sess-1', 'Rate limits')
    expect(namedTab()?.tabTitle).toBe('Rate limits')
  })

  it('replaces its own earlier automatic name', () => {
    seedTab({ tabTitle: 'Terminal 3' })
    useSessionStore.getState().nameAutomatically('sess-1', 'PR #490')
    useSessionStore.getState().nameAutomatically('sess-1', 'Add rate limits')
    expect(namedTab()?.tabTitle).toBe('Add rate limits')
  })
})

describe('useSessionStore — nameAutomatically keeps a name that was chosen', () => {
  setUpUseSessionStore()

  it('keeps the name the operator gave the tab', () => {
    seedTab({ tabTitle: 'Terminal 3' })
    useSessionStore.getState().renameSession('sess-1', 'Gateway work')
    useSessionStore.getState().nameAutomatically('sess-1', 'Rate limits')
    expect(namedTab()).toMatchObject({ tabTitle: 'Gateway work', titleSource: 'operator' })
  })

  it('keeps a name the tab opened with', () => {
    seedTab({ tabTitle: 'Resume review' })
    useSessionStore.getState().nameAutomatically('sess-1', 'Rate limits')
    expect(namedTab()?.tabTitle).toBe('Resume review')
  })
})

describe('useSessionStore — closeSession', () => {
  setUpUseSessionStore()

  it('removes session from store', async () => {
    const session = makeSession()
    useSessionStore.setState({ sessions: new Map([['sess-1', session]]) })
    mockElectronAPI.terminal.close.mockResolvedValue({})
    await useSessionStore.getState().closeSession('sess-1')
    expect(useSessionStore.getState().sessions.has('sess-1')).toBe(false)
  })

  it('disposes xterm instance if present', async () => {
    const session = makeSession()
    const dispose = vi.fn()
    useSessionStore.setState({
      sessions: new Map([['sess-1', session]]),
      terminalInstances: new Map([['sess-1', partialFake<TerminalInstance>({ dispose })]]),
    })
    mockElectronAPI.terminal.close.mockResolvedValue({})
    await useSessionStore.getState().closeSession('sess-1')
    expect(dispose).toHaveBeenCalled()
  })
})

describe('useSessionStore — closeSession — reopening', () => {
  setUpUseSessionStore()

  it('remembers a closed terminal for reopening, when it knows its folder', async () => {
    useNavigationStore.setState(useNavigationStore.getInitialState(), true)
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', makeSession({ cwd: '/work/api', tabTitle: 'Terminal 3' })],
        ['sess-2', makeSession({ id: 'sess-2' })],
      ]),
    })
    mockElectronAPI.terminal.close.mockResolvedValue({})
    await useSessionStore.getState().closeSession('sess-1')
    await useSessionStore.getState().closeSession('sess-2')
    expect(useNavigationStore.getState().closedTabs).toEqual([
      { projectId: 'proj-1', cwd: '/work/api', title: 'Terminal 3' },
    ])
  })
})

describe('useSessionStore — closeSession — an agent tab', () => {
  setUpUseSessionStore()

  it('closes an agent tab through agents.close, not the terminal', async () => {
    useSessionStore.setState({
      sessions: new Map([['sess-1', makeSession({ surface: 'agent' })]]),
    })
    mockElectronAPI.agents.close.mockResolvedValue({ data: true })
    await useSessionStore.getState().closeSession('sess-1')
    expect(mockElectronAPI.agents.close).toHaveBeenCalledWith({ sessionId: 'sess-1' })
    expect(mockElectronAPI.terminal.close).not.toHaveBeenCalled()
    expect(useSessionStore.getState().sessions.has('sess-1')).toBe(false)
  })

  it('does nothing for a session already removed, so main closing the tab cannot loop', async () => {
    await useSessionStore.getState().closeSession('gone')
    expect(mockElectronAPI.agents.close).not.toHaveBeenCalled()
    expect(mockElectronAPI.terminal.close).not.toHaveBeenCalled()
  })
})

describe('useSessionStore — closeSession — updates activeSessionIdByProject when closed session was active', () => {
  setUpUseSessionStore()

  it('updates activeSessionIdByProject when closed session was active', async () => {
    const session1 = makeSession({ id: 'sess-1' })
    const session2 = makeSession({ id: 'sess-2' })
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', session1],
        ['sess-2', session2],
      ]),
      projectViews: new Map([['proj-1', { terminalCounter: 0, activeSessionId: 'sess-1' }]]),
    })
    mockElectronAPI.terminal.close.mockResolvedValue({})
    await useSessionStore.getState().closeSession('sess-1')
    // sess-2 remains, should become active
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBe('sess-2')
  })

  it('removes project from activeSessionIdByProject when last session closed', async () => {
    const session = makeSession()
    useSessionStore.setState({
      sessions: new Map([['sess-1', session]]),
      projectViews: new Map([['proj-1', { terminalCounter: 0, activeSessionId: 'sess-1' }]]),
    })
    mockElectronAPI.terminal.close.mockResolvedValue({})
    await useSessionStore.getState().closeSession('sess-1')
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBeNull()
  })
})

describe('useSessionStore — closeSession — cascades close to child sessions with matching parentSessionId', () => {
  setUpUseSessionStore()

  it('cascades close to child sessions with matching parentSessionId', async () => {
    const parent = makeSession({ id: 'parent', projectId: 'proj-1' })
    const child = makeSession({ id: 'child', projectId: 'proj-1', parentSessionId: 'parent' })
    useSessionStore.setState({
      sessions: new Map([
        ['parent', parent],
        ['child', child],
      ]),
    })
    mockElectronAPI.terminal.close.mockResolvedValue({})
    await useSessionStore.getState().closeSession('parent')
    expect(useSessionStore.getState().sessions.has('parent')).toBe(false)
    expect(useSessionStore.getState().sessions.has('child')).toBe(false)
    expect(mockElectronAPI.terminal.close).toHaveBeenCalledWith('child')
    expect(mockElectronAPI.terminal.close).toHaveBeenCalledWith('parent')
  })
})

describe('useSessionStore — getSessionsForProject', () => {
  setUpUseSessionStore()

  it('returns only sessions belonging to the given project', () => {
    const s1 = makeSession({ id: 'sess-1', projectId: 'proj-1' })
    const s2 = makeSession({ id: 'sess-2', projectId: 'proj-2' })
    const s3 = makeSession({ id: 'sess-3', projectId: 'proj-1' })
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', s1],
        ['sess-2', s2],
        ['sess-3', s3],
      ]),
    })
    const sessions = useSessionStore.getState().getSessionsForProject('proj-1')
    expect(sessions).toHaveLength(2)
    expect(sessions.map((s) => s.id)).toContain('sess-1')
    expect(sessions.map((s) => s.id)).toContain('sess-3')
  })

  it('returns empty array for unknown project', () => {
    expect(useSessionStore.getState().getSessionsForProject('nonexistent')).toHaveLength(0)
  })
})

describe('useSessionStore — setActiveSessionForProject', () => {
  setUpUseSessionStore()

  it('marks the given session as active and others as backgrounded', () => {
    const s1 = makeSession({ id: 'sess-1', status: 'active' })
    const s2 = makeSession({ id: 'sess-2', status: 'active' })
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', s1],
        ['sess-2', s2],
      ]),
    })
    useSessionStore.getState().setActiveSessionForProject('proj-1', 'sess-2')
    expect(useSessionStore.getState().sessions.get('sess-2')?.status).toBe('active')
    expect(useSessionStore.getState().sessions.get('sess-1')?.status).toBe('backgrounded')
  })

  it('clears bell count for the newly active session', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession({ bellCount: 3 })]]) })
    useSessionStore.getState().setActiveSessionForProject('proj-1', 'sess-1')
    expect(useSessionStore.getState().getBellCountForSession('sess-1')).toBe(0)
  })
})

describe('useSessionStore — setActiveSessionForProject — keeps an exited tab closed when it is the one shown', () => {
  setUpUseSessionStore()

  it('keeps an exited tab closed when it is the one shown', () => {
    useSessionStore.setState({
      sessions: new Map([['sess-1', makeSession({ status: 'closed', bellCount: 1 })]]),
    })
    useSessionStore.getState().setActiveSessionForProject('proj-1', 'sess-1', 42)
    expect(useSessionStore.getState().sessions.get('sess-1')).toMatchObject({
      status: 'closed',
      bellCount: undefined,
      lastAttendedAt: 42,
    })
  })
})

describe('useSessionStore — setActiveSessionForProject — leaves a closed session closed, selected or not', () => {
  setUpUseSessionStore()

  // An exited terminal stays exited: the sidebar, Quick Actions and tab
  // cycling all leave out a closed session, whichever tab is shown.
  it('leaves a closed session closed, selected or not', () => {
    const ended = makeSession({ id: 'sess-1', status: 'closed' })
    const other = makeSession({ id: 'sess-2', status: 'closed' })
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', ended],
        ['sess-2', other],
      ]),
    })
    useSessionStore.getState().setActiveSessionForProject('proj-1', 'sess-2')
    expect(useSessionStore.getState().sessions.get('sess-1')?.status).toBe('closed')
    expect(useSessionStore.getState().sessions.get('sess-2')?.status).toBe('closed')
  })

  it('sets activeSessionIdByProject for the project', () => {
    const session = makeSession()
    useSessionStore.setState({ sessions: new Map([['sess-1', session]]) })
    useSessionStore.getState().setActiveSessionForProject('proj-1', 'sess-1')
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBe('sess-1')
  })
})

describe('useSessionStore — getActiveSessionForProject', () => {
  setUpUseSessionStore()

  it('returns the active session id', () => {
    useSessionStore.setState({
      projectViews: new Map([['proj-1', { terminalCounter: 0, activeSessionId: 'sess-1' }]]),
    })
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBe('sess-1')
  })

  it('returns null for unknown project', () => {
    expect(useSessionStore.getState().getActiveSessionForProject('unknown')).toBeNull()
  })
})

describe('useSessionStore — handleProcessExit', () => {
  setUpUseSessionStore()

  it('marks session status as closed and appends [exited] to title', () => {
    const session = makeSession({ tabTitle: 'Shell' })
    useSessionStore.setState({ sessions: new Map([['sess-1', session]]) })
    useSessionStore.getState().handleProcessExit('sess-1', 0)
    const updated = useSessionStore.getState().sessions.get('sess-1')
    expect(updated?.status).toBe('closed')
    expect(updated?.tabTitle).toBe('Shell [exited]')
    expect(updated?.closedAt).toBeDefined()
  })

  it('is a no-op for unknown session id', () => {
    const before = useSessionStore.getState().sessions
    useSessionStore.getState().handleProcessExit('unknown', 0)
    expect(useSessionStore.getState().sessions).toBe(before)
  })
})

describe('useSessionStore — what the agent and the operator signal', () => {
  setUpUseSessionStore()

  it('clearInferredAsk drops the bell and the screen choice, and is a no-op without either', () => {
    const choicePrompt = { question: 'Go?', options: [{ number: 1, label: 'Yes' }] }
    useSessionStore.setState({
      sessions: new Map([['sess-1', makeSession({ bellCount: 2, choicePrompt })]]),
    })
    useSessionStore.getState().clearInferredAsk('sess-1')
    const cleared = useSessionStore.getState().sessions.get('sess-1')!
    expect(cleared.bellCount).toBeUndefined()
    expect(cleared.choicePrompt).toBeUndefined()
    const before = useSessionStore.getState().sessions
    useSessionStore.getState().clearInferredAsk('sess-1')
    expect(useSessionStore.getState().sessions).toBe(before)
  })

  it('setAgentTurn records whether the agent is mid-turn', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
    useSessionStore.getState().setAgentTurn('sess-1', true)
    expect(useSessionStore.getState().sessions.get('sess-1')!.agentTurn).toBe(true)
  })
})

describe('useSessionStore — agent turn end', () => {
  setUpUseSessionStore()

  it('setAgentTurn stamps when a turn ends, and only then', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
    const { setAgentTurn } = useSessionStore.getState()
    setAgentTurn('sess-1', false, 100)
    expect(useSessionStore.getState().sessions.get('sess-1')!.agentTurnEndedAt).toBeUndefined()
    setAgentTurn('sess-1', true, 200)
    setAgentTurn('sess-1', false, 300)
    setAgentTurn('sess-1', false, 400)
    expect(useSessionStore.getState().sessions.get('sess-1')!.agentTurnEndedAt).toBe(300)
  })

  it('setAgentTurn stamps when a turn begins, once for the turn', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
    const { setAgentTurn } = useSessionStore.getState()
    setAgentTurn('sess-1', true, 200)
    setAgentTurn('sess-1', true, 250)
    expect(useSessionStore.getState().sessions.get('sess-1')!.agentTurnStartedAt).toBe(200)
  })

  it('restoreAgentTurn takes the end main remembered, for a window that reloaded', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
    useSessionStore.getState().restoreAgentTurn('sess-1', false, 700)
    const session = useSessionStore.getState().sessions.get('sess-1')!
    expect([session.agentTurn, session.agentTurnEndedAt]).toEqual([false, 700])
  })
})

describe('useSessionStore — bell counts', () => {
  setUpUseSessionStore()

  it('incrementBellCount increases count', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
    useSessionStore.getState().incrementBellCount('sess-1')
    useSessionStore.getState().incrementBellCount('sess-1')
    expect(useSessionStore.getState().getBellCountForSession('sess-1')).toBe(2)
  })

  it('clearBellCount removes entry', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession({ bellCount: 3 })]]) })
    useSessionStore.getState().clearBellCount('sess-1')
    expect(useSessionStore.getState().getBellCountForSession('sess-1')).toBe(0)
  })

  it('clearBellCount is a no-op when count is already 0', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
    const before = useSessionStore.getState().sessions
    useSessionStore.getState().clearBellCount('sess-1')
    expect(useSessionStore.getState().sessions).toBe(before)
  })

  it('getBellCountForSession returns 0 for unknown session', () => {
    expect(useSessionStore.getState().getBellCountForSession('unknown')).toBe(0)
  })
})

describe('useSessionStore — bell counts — getBellCountForProject sums bell counts across all project sessions', () => {
  setUpUseSessionStore()

  it('getBellCountForProject sums bell counts across all project sessions', () => {
    const s1 = makeSession({ id: 'sess-1', projectId: 'proj-1' })
    const s2 = makeSession({ id: 'sess-2', projectId: 'proj-1' })
    const s3 = makeSession({ id: 'sess-3', projectId: 'proj-2' })
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', { ...s1, bellCount: 2 }],
        ['sess-2', { ...s2, bellCount: 3 }],
        ['sess-3', { ...s3, bellCount: 10 }],
      ]),
    })
    expect(useSessionStore.getState().getBellCountForProject('proj-1')).toBe(5)
    expect(useSessionStore.getState().getBellCountForProject('proj-2')).toBe(10)
  })
})

describe('useSessionStore — busy state', () => {
  setUpUseSessionStore()

  it('setSessionBusy marks session as busy', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
    useSessionStore.getState().setSessionBusy('sess-1')
    expect(useSessionStore.getState().isSessionBusy('sess-1')).toBe(true)
  })

  it('setSessionBusy is idempotent (no extra re-renders)', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
    useSessionStore.getState().setSessionBusy('sess-1')
    const before = useSessionStore.getState().sessions
    useSessionStore.getState().setSessionBusy('sess-1')
    expect(useSessionStore.getState().sessions).toBe(before)
  })

  it('setSessionIdle removes busy mark', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
    useSessionStore.getState().setSessionBusy('sess-1')
    useSessionStore.getState().setSessionIdle('sess-1')
    expect(useSessionStore.getState().isSessionBusy('sess-1')).toBe(false)
  })

  it('setSessionIdle is a no-op when session is not busy', () => {
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
    const before = useSessionStore.getState().sessions
    useSessionStore.getState().setSessionIdle('sess-1')
    expect(useSessionStore.getState().sessions).toBe(before)
  })

  it('isSessionBusy returns false for unknown session', () => {
    expect(useSessionStore.getState().isSessionBusy('unknown')).toBe(false)
  })
})

describe('useSessionStore — busy state — isProjectBusy returns true when any session in project is busy', () => {
  setUpUseSessionStore()

  it('isProjectBusy returns true when any session in project is busy', () => {
    const s1 = makeSession({ id: 'sess-1', projectId: 'proj-1' })
    const s2 = makeSession({ id: 'sess-2', projectId: 'proj-1' })
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', s1],
        ['sess-2', { ...s2, busy: true }],
      ]),
    })
    expect(useSessionStore.getState().isProjectBusy('proj-1')).toBe(true)
  })

  it('isProjectBusy returns false when no session in project is busy', () => {
    const s1 = makeSession({ id: 'sess-1', projectId: 'proj-1' })
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', s1],
        [
          'sess-other',
          { ...makeSession({ id: 'sess-other', projectId: 'proj-other' }), busy: true },
        ],
      ]),
    })
    expect(useSessionStore.getState().isProjectBusy('proj-1')).toBe(false)
  })
})

describe('useSessionStore — setTerminalInstance / getTerminalInstance', () => {
  setUpUseSessionStore()

  it('stores and retrieves terminal instance by sessionId', () => {
    const fakeTerminal = partialFake<TerminalInstance>({ dispose: vi.fn() })
    useSessionStore.getState().setTerminalInstance('sess-1', fakeTerminal)
    expect(useSessionStore.getState().getTerminalInstance('sess-1')).toBe(fakeTerminal)
  })

  it('returns undefined for unknown session', () => {
    expect(useSessionStore.getState().getTerminalInstance('unknown')).toBeUndefined()
  })
})

/** The hooks every "useSessionStore — split pane actions" describe registers. */
function setUpUseSessionStoreSplitPaneActions(): void {
  setUpUseSessionStore()

  // Every split is made from the tab on screen.
  beforeEach(() => {
    vi.stubGlobal('crypto', { randomUUID: vi.fn(() => 'split-uuid') })
    useSessionStore.getState().setActiveSessionForProject('proj-1', 'sess-a')
  })
}

describe('useSessionStore — split pane actions', () => {
  setUpUseSessionStoreSplitPaneActions()

  it('getPaneLayout returns null when no layout set', () => {
    expect(useSessionStore.getState().getPaneLayout('proj-1')).toBeNull()
  })

  it('getFocusedSession returns null when nothing focused', () => {
    expect(useSessionStore.getState().getFocusedSession('proj-1')).toBeNull()
  })

  it('setFocusedSession stores the focused pane of the split on screen', () => {
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'vertical' })
    useSessionStore.getState().setFocusedSession('proj-1', 'sess-a')
    expect(useSessionStore.getState().getFocusedSession('proj-1')).toBe('sess-a')
  })

  it('getFocusedSession names no pane while no split is on screen', () => {
    useSessionStore.getState().setFocusedSession('proj-1', 'sess-a')
    expect(useSessionStore.getState().getFocusedSession('proj-1')).toBeNull()
  })
})

describe('useSessionStore — split pane actions — activateSplit creates a split layout from a single session', () => {
  setUpUseSessionStoreSplitPaneActions()

  it('activateSplit creates a split layout from a single session', () => {
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'vertical' })
    expect(useSessionStore.getState().getPaneLayout('proj-1')).toMatchObject({
      type: 'split',
      direction: 'vertical',
      first: { type: 'leaf', sessionId: 'sess-a' },
      second: { type: 'leaf', sessionId: 'sess-b' },
      ratio: 0.5,
    })
  })

  it('activateSplit sets the new session as focused', () => {
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'horizontal' })
    expect(useSessionStore.getState().getFocusedSession('proj-1')).toBe('sess-b')
  })
})

describe('useSessionStore — split pane actions — activateSplit splits an existing layout leaf', () => {
  setUpUseSessionStoreSplitPaneActions()

  it('activateSplit splits an existing layout leaf', () => {
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'vertical' })
    useSessionStore.getState().setFocusedSession('proj-1', 'sess-b')
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-b', newId: 'sess-c', direction: 'horizontal' })
    expect(useSessionStore.getState().getPaneLayout('proj-1')).toMatchObject({
      type: 'split',
      first: { type: 'leaf', sessionId: 'sess-a' },
      second: {
        type: 'split',
        direction: 'horizontal',
        first: { type: 'leaf', sessionId: 'sess-b' },
        second: { type: 'leaf', sessionId: 'sess-c' },
      },
    })
  })
})

describe('useSessionStore — split pane actions — setSplitRatio updates the ratio of a split node', () => {
  setUpUseSessionStoreSplitPaneActions()

  it('setSplitRatio updates the ratio of a split node', () => {
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'vertical' })
    const layout = useSessionStore.getState().getPaneLayout('proj-1')!
    const id = layout.type === 'split' ? layout.id : 'not a split'
    useSessionStore.getState().setSplitRatio('proj-1', id, 0.7)
    expect(useSessionStore.getState().getPaneLayout('proj-1')).toMatchObject({
      type: 'split',
      id,
      ratio: 0.7,
    })
  })

  it('setSplitRatio is no-op when no layout exists', () => {
    useSessionStore.getState().setSplitRatio('proj-1', 'noop', 0.5)
    expect(useSessionStore.getState().getPaneLayout('proj-1')).toBeNull()
  })

  it('closeSplitLeaf removes a leaf and collapses split to null when 1 left', () => {
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'vertical' })
    useSessionStore.getState().closeSplitLeaf('proj-1', 'sess-b')
    expect(useSessionStore.getState().getPaneLayout('proj-1')).toBeNull()
  })
})

describe('useSessionStore — split pane actions — closeSplitLeaf sets the surviving session as active', () => {
  setUpUseSessionStoreSplitPaneActions()

  it('closeSplitLeaf sets the surviving session as active', () => {
    useSessionStore.getState().setFocusedSession('proj-1', 'sess-b')
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'vertical' })
    useSessionStore.getState().closeSplitLeaf('proj-1', 'sess-b')
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBe('sess-a')
  })

  it('closeSplitLeaf keeps layout when 2+ panes remain', () => {
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'vertical' })
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-b', newId: 'sess-c', direction: 'horizontal' })
    useSessionStore.getState().closeSplitLeaf('proj-1', 'sess-c')
    expect(useSessionStore.getState().getPaneLayout('proj-1')).toMatchObject({
      type: 'split',
      first: { type: 'leaf', sessionId: 'sess-a' },
      second: { type: 'leaf', sessionId: 'sess-b' },
    })
  })
})

describe('useSessionStore — split pane actions — closeSplitLeaf moves focus to first remaining leaf when focused one is closed', () => {
  setUpUseSessionStoreSplitPaneActions()

  it('closeSplitLeaf moves focus to first remaining leaf when focused one is closed', () => {
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'vertical' })
    useSessionStore.getState().setFocusedSession('proj-1', 'sess-b')
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-b', newId: 'sess-c', direction: 'horizontal' })
    useSessionStore.getState().setFocusedSession('proj-1', 'sess-c')
    useSessionStore.getState().closeSplitLeaf('proj-1', 'sess-c')
    // leafIds after removal = ['sess-a', 'sess-b'], first remaining = 'sess-a'
    expect(useSessionStore.getState().getFocusedSession('proj-1')).toBe('sess-a')
  })
})

describe('useSessionStore — split pane actions — closeSession clears the layout when the only split session is closed', () => {
  setUpUseSessionStoreSplitPaneActions()

  it('closeSession clears the layout when the only split session is closed', async () => {
    mockElectronAPI.terminal.close.mockResolvedValue({})
    useSessionStore
      .getState()
      .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'vertical' })
    useSessionStore.setState((s) => {
      const sessions = new Map(s.sessions)
      sessions.set('sess-a', makeSession({ id: 'sess-a', projectId: 'proj-1' }))
      sessions.set('sess-b', makeSession({ id: 'sess-b', projectId: 'proj-1' }))
      return { sessions }
    })
    await useSessionStore.getState().closeSession('sess-a')
    await useSessionStore.getState().closeSession('sess-b')
    expect(useSessionStore.getState().getPaneLayout('proj-1')).toBeNull()
  })
})

describe('useSessionStore — split pane actions — closing the active pane keeps the rest of its split on screen', () => {
  setUpUseSessionStoreSplitPaneActions()

  it('closing the active pane keeps the rest of its split on screen', () => {
    seedThreeWaySplit()
    useSessionStore.getState().closeSplitLeaf('proj-1', 'sess-c')
    expect(leafIds(useSessionStore.getState().getPaneLayout('proj-1')!)).toEqual([
      'sess-a',
      'sess-b',
    ])
  })

  it('ending the active pane of a split activates the pane left on screen', async () => {
    seedThreeWaySplit()
    useSessionStore.getState().closeSplitLeaf('proj-1', 'sess-c')
    useSessionStore.getState().setActiveSessionForProject('proj-1', 'sess-b')
    await useSessionStore.getState().closeSession('sess-b')
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBe('sess-a')
  })
})

/** sess-a | (sess-b / sess-c) on screen, sess-z off it in front, sess-c active. */
function seedThreeWaySplit(): void {
  mockElectronAPI.terminal.close.mockResolvedValue({})
  useSessionStore
    .getState()
    .activateSplit('proj-1', { targetId: 'sess-a', newId: 'sess-b', direction: 'vertical' })
  useSessionStore
    .getState()
    .activateSplit('proj-1', { targetId: 'sess-b', newId: 'sess-c', direction: 'horizontal' })
  const sessions = new Map(
    ['sess-a', 'sess-b', 'sess-c', 'sess-z'].map((id) => [
      id,
      makeSession({ id, projectId: 'proj-1' }),
    ])
  )
  useSessionStore.setState((s) => ({ sessions: new Map([...s.sessions, ...sessions]) }))
  useSessionStore.getState().reorderSessions('proj-1', ['sess-z', 'sess-a', 'sess-b', 'sess-c'])
  useSessionStore.getState().setActiveSessionForProject('proj-1', 'sess-c')
}

const leavesOnScreen = () => {
  const layout = sessionState().getPaneLayout('proj-1')
  return layout ? leafIds(layout) : null
}

/** The hooks every "useSessionStore — a split belongs to the tab it was made in" describe registers. */
function setUpUseSessionStoreASplitBelongs(): void {
  setUpUseSessionStore()

  beforeEach(() => {
    vi.stubGlobal('crypto', { randomUUID: vi.fn(() => 'split-uuid') })
    sessionState().setActiveSessionForProject('proj-1', 'sess-a')
    sessionState().activateSplit('proj-1', {
      targetId: 'sess-a',
      newId: 'sess-b',
      direction: 'horizontal',
    })
  })
}

describe('useSessionStore — a split belongs to the tab it was made in', () => {
  setUpUseSessionStoreASplitBelongs()

  it('a new tab shows alone, and the split comes back with its own tab', () => {
    sessionState().setActiveSessionForProject('proj-1', 'sess-c')
    expect(leavesOnScreen()).toBeNull()
    sessionState().setActiveSessionForProject('proj-1', 'sess-a')
    expect(leavesOnScreen()).toEqual(['sess-a', 'sess-b'])
    sessionState().setActiveSessionForProject('proj-1', 'sess-b')
    expect(leavesOnScreen()).toEqual(['sess-a', 'sess-b'])
  })

  it('names no focused pane while the split is off screen', () => {
    expect(sessionState().getFocusedSession('proj-1')).toBe('sess-b')
    sessionState().setActiveSessionForProject('proj-1', 'sess-c')
    expect(sessionState().getFocusedSession('proj-1')).toBeNull()
  })

  it('each tab keeps its own split', () => {
    sessionState().setActiveSessionForProject('proj-1', 'sess-c')
    sessionState().activateSplit('proj-1', {
      targetId: 'sess-c',
      newId: 'sess-d',
      direction: 'vertical',
    })
    expect(leavesOnScreen()).toEqual(['sess-c', 'sess-d'])
    sessionState().setActiveSessionForProject('proj-1', 'sess-a')
    expect(leavesOnScreen()).toEqual(['sess-a', 'sess-b'])
  })
})

describe("useSessionStore — a split belongs to the tab it was made in — closing a pane of one tab's split leaves the other tab's split alone", () => {
  setUpUseSessionStoreASplitBelongs()

  it("closing a pane of one tab's split leaves the other tab's split alone", () => {
    sessionState().setActiveSessionForProject('proj-1', 'sess-c')
    sessionState().activateSplit('proj-1', {
      targetId: 'sess-c',
      newId: 'sess-d',
      direction: 'vertical',
    })
    sessionState().closeSplitLeaf('proj-1', 'sess-d')
    expect(leavesOnScreen()).toBeNull()
    sessionState().setActiveSessionForProject('proj-1', 'sess-a')
    expect(leavesOnScreen()).toEqual(['sess-a', 'sess-b'])
  })

  it('unsplitting a tab that is off screen leaves the tab on screen as it was', () => {
    sessionState().setActiveSessionForProject('proj-1', 'sess-c')
    sessionState().closeSplitLeaf('proj-1', 'sess-b')
    expect(sessionState().getActiveSessionForProject('proj-1')).toBe('sess-c')
    sessionState().setActiveSessionForProject('proj-1', 'sess-a')
    expect(leavesOnScreen()).toBeNull()
  })

  it('unsplitting a pane that is in no split changes nothing', () => {
    const before = sessionState().projectViews
    sessionState().closeSplitLeaf('proj-1', 'sess-c')
    expect(sessionState().projectViews).toBe(before)
  })
})

describe('useSessionStore — getScratchSessions', () => {
  setUpUseSessionStore()

  it('returns sessions with SCRATCH_PROJECT_ID', () => {
    const SCRATCH = '00000000-0000-0000-0000-000000000000'
    const s1 = makeSession({ id: 'sess-1', projectId: SCRATCH })
    const s2 = makeSession({ id: 'sess-2', projectId: 'proj-1' })
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', s1],
        ['sess-2', s2],
      ]),
    })
    const scratch = useSessionStore.getState().getScratchSessions()
    expect(scratch).toHaveLength(1)
    expect(scratch[0].id).toBe('sess-1')
  })

  it('returns empty array when no scratch sessions exist', () => {
    useSessionStore.setState({ sessions: new Map() })
    expect(useSessionStore.getState().getScratchSessions()).toHaveLength(0)
  })
})

describe('useSessionStore — reorderSessions', () => {
  setUpUseSessionStore()

  it('lists the project in the given order, untracked sessions last', () => {
    const s1 = makeSession({ id: 'sess-1', projectId: 'proj-1' })
    const s2 = makeSession({ id: 'sess-2', projectId: 'proj-1' })
    const s3 = makeSession({ id: 'sess-3', projectId: 'proj-1' })
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', s1],
        ['sess-2', s2],
        ['sess-3', s3],
      ]),
    })
    useSessionStore.getState().reorderSessions('proj-1', ['sess-2', 'sess-1'])
    const ordered = useSessionStore.getState().getSessionsForProject('proj-1')
    expect(ordered.map((s) => s.id)).toEqual(['sess-2', 'sess-1', 'sess-3'])
  })
})

describe('useSessionStore — moveSession', () => {
  setUpUseSessionStore()

  it('updates session projectId to target', () => {
    const s = makeSession({ id: 'sess-1', projectId: 'proj-1' })
    useSessionStore.setState({ sessions: new Map([['sess-1', s]]) })
    useSessionStore.getState().moveSession('sess-1', 'proj-2')
    expect(useSessionStore.getState().sessions.get('sess-1')?.projectId).toBe('proj-2')
  })

  it('updates activeSessionIdByProject — removes from old, sets in target', () => {
    const s = makeSession({ id: 'sess-1', projectId: 'proj-1' })
    useSessionStore.setState({
      sessions: new Map([['sess-1', s]]),
      projectViews: new Map([['proj-1', { terminalCounter: 0, activeSessionId: 'sess-1' }]]),
    })
    useSessionStore.getState().moveSession('sess-1', 'proj-2')
    const active = new Map(
      [...useSessionStore.getState().projectViews].map(([pid, v]) => [pid, v.activeSessionId])
    )
    expect(active.has('proj-1')).toBe(false)
    expect(active.get('proj-2')).toBe('sess-1')
  })
})

describe('useSessionStore — moveSession — removes sessionId from old project order, appends to target order', () => {
  setUpUseSessionStore()

  it('removes sessionId from old project order, appends to target order', () => {
    const s1 = makeSession({ id: 'sess-1', projectId: 'proj-1' })
    const s2 = makeSession({ id: 'sess-2', projectId: 'proj-1' })
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', s1],
        ['sess-2', s2],
      ]),
      projectViews: new Map([
        ['proj-1', { terminalCounter: 0, order: ['sess-1', 'sess-2'] }],
        ['proj-2', { terminalCounter: 0, order: ['sess-3'] }],
      ]),
    })
    useSessionStore.getState().moveSession('sess-1', 'proj-2')
    expect(useSessionStore.getState().projectViews.get('proj-1')?.order).toEqual(['sess-2'])
    expect(useSessionStore.getState().projectViews.get('proj-2')?.order).toEqual([
      'sess-3',
      'sess-1',
    ])
  })

  it('is a no-op for unknown session', () => {
    const before = useSessionStore.getState()
    useSessionStore.getState().moveSession('nonexistent', 'proj-2')
    expect(useSessionStore.getState().sessions).toBe(before.sessions)
    expect(useSessionStore.getState().projectViews).toBe(before.projectViews)
  })
})

describe('useSessionStore — moveSession — clears focusedSession for old project when moved session was focused', () => {
  setUpUseSessionStore()

  it('clears focusedSession for old project when moved session was focused', () => {
    const s = makeSession({ id: 'sess-1', projectId: 'proj-1' })
    useSessionStore.setState({
      sessions: new Map([['sess-1', s]]),
      projectViews: new Map([['proj-1', { terminalCounter: 0, focusedSessionId: 'sess-1' }]]),
    })
    useSessionStore.getState().moveSession('sess-1', 'proj-2')
    expect(useSessionStore.getState().getFocusedSession('proj-1')).toBeNull()
  })
})

// A supervised agent's terminal is spawned in the main process; this takes
// ownership of it so it becomes an ordinary tab.
const adopted = {
  sessionId: 'terminal-1',
  projectId: 'proj-1',
  tabTitle: 'feat/x',
  scrollbackLimit: 5000,
}

/** The hooks every "adoptSession" describe registers. */
function setUpAdoptSession(): void {
  beforeEach(() => resetStore())
}

describe('adoptSession', () => {
  setUpAdoptSession()

  it('keeps the folder it runs in, so an agent tab can show paths relative to it', () => {
    useSessionStore.getState().adoptSession({ ...adopted, cwd: '/repo/.worktrees/x' })
    expect(useSessionStore.getState().sessions.get('terminal-1')?.cwd).toBe('/repo/.worktrees/x')
  })

  it('records it as an agent’s terminal', () => {
    useSessionStore.getState().adoptSession(adopted)
    expect(useSessionStore.getState().sessions.get('terminal-1')).toMatchObject({
      id: 'terminal-1',
      projectId: 'proj-1',
      tabTitle: 'feat/x',
      type: 'agent',
      status: 'active',
    })
  })

  it('shows it, when the project has nothing showing', () => {
    useSessionStore.getState().adoptSession(adopted)
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBe('terminal-1')
  })

  it('does not steal focus from a terminal the operator is already looking at', () => {
    useSessionStore.setState({
      projectViews: new Map([['proj-1', { activeSessionId: 'existing', terminalCounter: 0 }]]),
    })
    useSessionStore.getState().adoptSession(adopted)
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBe('existing')
  })
})

describe('adoptSession — appends to an explicit tab order when the project has one', () => {
  setUpAdoptSession()

  it('appends to an explicit tab order when the project has one', () => {
    useSessionStore.setState({
      projectViews: new Map([['proj-1', { order: ['sess-1'], terminalCounter: 0 }]]),
    })
    useSessionStore.getState().adoptSession(adopted)
    expect(useSessionStore.getState().projectViews.get('proj-1')?.order).toEqual([
      'sess-1',
      'terminal-1',
    ])
  })

  it('leaves a project with no explicit order without one', () => {
    useSessionStore.getState().adoptSession(adopted)
    expect(useSessionStore.getState().projectViews.get('proj-1')?.order).toBeUndefined()
  })

  it('ignores a repeat, so a re-sent notification is not a second tab', () => {
    useSessionStore.getState().adoptSession(adopted)
    useSessionStore.getState().adoptSession({ ...adopted, tabTitle: 'changed' })
    expect(useSessionStore.getState().sessions.size).toBe(1)
    expect(useSessionStore.getState().sessions.get('terminal-1')?.tabTitle).toBe('feat/x')
  })
})

function seed(overrides: Partial<TerminalSession> = {}) {
  const session = makeSession(overrides)
  useSessionStore.setState({ sessions: new Map([[session.id, session]]) })
  return session
}

/** The hooks every "activity, attention and notes (feature 030)" describe registers. */
function setUpActivityAttentionAndNotes(): void {
  beforeEach(() => {
    resetStore()
    vi.clearAllMocks()
  })
}

describe('activity, attention and notes (feature 030) — stampActivity', () => {
  setUpActivityAttentionAndNotes()

  it('records the supplied time without reading the clock itself', () => {
    seed({ lastActivityAt: 100 })
    useSessionStore.getState().stampActivity('sess-1', 4242)
    expect(useSessionStore.getState().sessions.get('sess-1')!.lastActivityAt).toBe(4242)
  })

  it('leaves every other field alone', () => {
    const before = seed({ tabTitle: 'Keep me', bellCount: 2 })
    useSessionStore.getState().stampActivity('sess-1', 999)
    const after = useSessionStore.getState().sessions.get('sess-1')!
    expect(after).toEqual({ ...before, lastActivityAt: 999 })
  })

  it('is a no-op for an unknown session', () => {
    const before = useSessionStore.getState().sessions
    useSessionStore.getState().stampActivity('nope', 1)
    expect(useSessionStore.getState().sessions).toBe(before)
  })
})

describe('activity, attention and notes (feature 030) — lastActivityAt backfill (FR-007)', () => {
  setUpActivityAttentionAndNotes()

  it('createSession stamps lastActivityAt from createdAt', async () => {
    mockElectronAPI.terminal.create.mockResolvedValue({ sessionId: 'new-1' })
    await useSessionStore.getState().createSession(shellRequest({ title: 'T', cwd: '/tmp' }))
    const created = useSessionStore.getState().sessions.get('new-1')!
    expect(created.lastActivityAt).toBe(Date.parse(created.createdAt))
  })

  it('adoptSession stamps lastActivityAt from createdAt', () => {
    useSessionStore.getState().adoptSession({
      sessionId: 'adopted-1',
      projectId: 'proj-1',
      tabTitle: 'Agent',
      scrollbackLimit: 10000,
    })
    const adopted = useSessionStore.getState().sessions.get('adopted-1')!
    expect(adopted.lastActivityAt).toBe(Date.parse(adopted.createdAt))
  })

  it('a newly created session starts idle', async () => {
    mockElectronAPI.terminal.create.mockResolvedValue({ sessionId: 'new-2' })
    await useSessionStore.getState().createSession(shellRequest({ title: 'T', cwd: '/tmp' }))
    expect(useSessionStore.getState().sessions.get('new-2')!.agentState).toBe('idle')
  })
})

describe('activity, attention and notes (feature 030) — lastAttendedAt', () => {
  setUpActivityAttentionAndNotes()

  it('is stamped when the session becomes the visible one', () => {
    seed()
    useSessionStore.getState().setActiveSessionForProject('proj-1', 'sess-1', 777)
    expect(useSessionStore.getState().sessions.get('sess-1')!.lastAttendedAt).toBe(777)
  })

  it('is not stamped on the sessions that were deactivated', () => {
    const a = makeSession({ id: 'a' })
    const b = makeSession({ id: 'b' })
    useSessionStore.setState({
      sessions: new Map([
        ['a', a],
        ['b', b],
      ]),
    })
    useSessionStore.getState().setActiveSessionForProject('proj-1', 'a', 555)
    expect(useSessionStore.getState().sessions.get('b')!.lastAttendedAt).toBeUndefined()
  })
})

describe('setSessionScreen', () => {
  setUpUseSessionStore()

  it("records a session's last visible line", async () => {
    mockElectronAPI.terminal.create.mockResolvedValue({ sessionId: 'scr-1' })
    await useSessionStore.getState().createSession(shellRequest())
    useSessionStore.getState().setSessionScreen('scr-1', { latestLine: 'done', choicePrompt: null })
    const session = useSessionStore.getState().sessions.get('scr-1')
    expect(session?.latestLine).toBe('done')
    expect(session?.choicePrompt).toBeUndefined()
  })

  it('does nothing for an unknown session', () => {
    const before = useSessionStore.getState().sessions
    useSessionStore.getState().setSessionScreen('nobody', { latestLine: 'x', choicePrompt: null })
    expect(useSessionStore.getState().sessions).toBe(before)
  })
})

const SHOWN_PROMPT = {
  question: 'Do you want to create a.txt?',
  options: [
    { number: 1, label: 'Yes' },
    { number: 2, label: 'No' },
  ],
}

async function sessionShowing(line: string) {
  mockElectronAPI.terminal.create.mockResolvedValue({ sessionId: 'scr-2' })
  await useSessionStore.getState().createSession(shellRequest())
  useSessionStore
    .getState()
    .setSessionScreen('scr-2', { latestLine: line, choicePrompt: SHOWN_PROMPT })
}

describe('setSessionScreen — a read that matches what the session already shows', () => {
  setUpUseSessionStore()

  it('leaves the sessions map as it was for the same line and an equal prompt', async () => {
    await sessionShowing('Do you want to create a.txt?')
    const before = useSessionStore.getState().sessions
    useSessionStore.getState().setSessionScreen('scr-2', {
      latestLine: 'Do you want to create a.txt?',
      choicePrompt: { ...SHOWN_PROMPT, options: SHOWN_PROMPT.options.map((o) => ({ ...o })) },
    })
    expect(useSessionStore.getState().sessions).toBe(before)
  })
})

describe('setSessionScreen — a read that differs from what the session shows', () => {
  setUpUseSessionStore()

  it('writes a changed latest line', async () => {
    await sessionShowing('before')
    useSessionStore
      .getState()
      .setSessionScreen('scr-2', { latestLine: 'after', choicePrompt: SHOWN_PROMPT })
    expect(useSessionStore.getState().sessions.get('scr-2')?.latestLine).toBe('after')
  })

  it('writes a reworded question over the same options', async () => {
    await sessionShowing('line')
    useSessionStore.getState().setSessionScreen('scr-2', {
      latestLine: 'line',
      choicePrompt: { ...SHOWN_PROMPT, question: 'Overwrite a.txt?' },
    })
    expect(useSessionStore.getState().sessions.get('scr-2')?.choicePrompt?.question).toBe(
      'Overwrite a.txt?'
    )
  })

  it('writes when the prompt goes away', async () => {
    await sessionShowing('line')
    useSessionStore.getState().setSessionScreen('scr-2', { latestLine: 'line', choicePrompt: null })
    expect(useSessionStore.getState().sessions.get('scr-2')?.choicePrompt).toBeUndefined()
  })
})

describe('createSession — resuming', () => {
  setUpUseSessionStore()

  it('asks for the command the terminal should run when it opens', async () => {
    mockElectronAPI.terminal.create.mockResolvedValue({ sessionId: 'res-1' })
    await useSessionStore
      .getState()
      .createSession(
        shellRequest({ title: '', cwd: '/repo', initialCommand: 'claude --resume abc' })
      )
    expect(mockElectronAPI.terminal.create).toHaveBeenCalledWith(
      expect.objectContaining({ initialCommand: 'claude --resume abc' })
    )
  })

  it('asks for no command when there is none', async () => {
    mockElectronAPI.terminal.create.mockResolvedValue({ sessionId: 'res-2' })
    await useSessionStore.getState().createSession(shellRequest({ title: '', cwd: '/repo' }))
    expect(mockElectronAPI.terminal.create.mock.calls.at(-1)?.[0]).not.toHaveProperty(
      'initialCommand'
    )
  })
})

describe("useSessionStore — a scheduled run's session stays out of the lists", () => {
  setUpUseSessionStore()

  it('creates a background session hidden and leaves it out of its project’s tabs', async () => {
    mockElectronAPI.terminal.create.mockResolvedValueOnce({ sessionId: 'mine' })
    mockElectronAPI.terminal.create.mockResolvedValueOnce({ sessionId: 'scheduled' })
    await useSessionStore.getState().createSession(shellRequest())
    await useSessionStore.getState().createSession(shellRequest({ background: true }))
    expect(useSessionStore.getState().sessions.get('scheduled')?.hidden).toBe(true)
    expect(
      useSessionStore
        .getState()
        .getSessionsForProject('proj-1')
        .map((s) => s.id)
    ).toEqual(['mine'])
  })

  it('lists a hidden session once it is shown', () => {
    useSessionStore.setState({
      sessions: new Map([['scheduled', makeSession({ id: 'scheduled', hidden: true })]]),
    })
    useSessionStore.getState().showSession('scheduled')
    expect(
      useSessionStore
        .getState()
        .getSessionsForProject('proj-1')
        .map((s) => s.id)
    ).toEqual(['scheduled'])
  })
})

describe("adoptSession — a scheduled run's agent tab", () => {
  setUpAdoptSession()

  it('adopts a hidden agent tab without listing it or showing it', () => {
    useSessionStore.getState().adoptSession({ ...adopted, hidden: true })
    expect(useSessionStore.getState().getSessionsForProject('proj-1')).toEqual([])
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBeNull()
  })
})

describe('useSessionStore — closing the active tab never shows a hidden session', () => {
  setUpUseSessionStore()

  it('activates the next listed tab, passing over a hidden one', async () => {
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', makeSession({ id: 'sess-1' })],
        ['scheduled', makeSession({ id: 'scheduled', hidden: true })],
        ['sess-2', makeSession({ id: 'sess-2' })],
      ]),
      projectViews: new Map([['proj-1', { terminalCounter: 0, activeSessionId: 'sess-1' }]]),
    })
    mockElectronAPI.terminal.close.mockResolvedValue({})
    await useSessionStore.getState().closeSession('sess-1')
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBe('sess-2')
  })

  it('leaves nothing active when only hidden sessions remain', async () => {
    useSessionStore.setState({
      sessions: new Map([
        ['sess-1', makeSession({ id: 'sess-1' })],
        ['scheduled', makeSession({ id: 'scheduled', hidden: true })],
      ]),
      projectViews: new Map([['proj-1', { terminalCounter: 0, activeSessionId: 'sess-1' }]]),
    })
    mockElectronAPI.terminal.close.mockResolvedValue({})
    await useSessionStore.getState().closeSession('sess-1')
    expect(useSessionStore.getState().getActiveSessionForProject('proj-1')).toBeNull()
  })
})

const askChoice = { question: 'Go?', options: [{ number: 1, label: 'Yes' }] }
const screenWith = (choicePrompt: typeof askChoice | null) => ({ latestLine: 'line', choicePrompt })
const askedAtOf = () => useSessionStore.getState().sessions.get('sess-1')!.askedAt

function setUpAskedAt(): void {
  setUpUseSessionStore()
  beforeEach(() => {
    vi.useFakeTimers()
    useSessionStore.setState({ sessions: new Map([['sess-1', makeSession()]]) })
  })
  afterEach(() => {
    vi.useRealTimers()
  })
}

describe('useSessionStore — when a bell started an ask', () => {
  setUpAskedAt()

  it('stamps the first bell and keeps that time through later bells', () => {
    vi.setSystemTime(1000)
    useSessionStore.getState().incrementBellCount('sess-1')
    vi.setSystemTime(5000)
    useSessionStore.getState().incrementBellCount('sess-1')
    expect(askedAtOf()).toBe(1000)
  })

  it('clears the time when the last bell is cleared', () => {
    vi.setSystemTime(1000)
    useSessionStore.getState().incrementBellCount('sess-1')
    useSessionStore.getState().clearBellCount('sess-1')
    expect(askedAtOf()).toBeUndefined()
  })

  it('clears the time when typing answers the ask', () => {
    vi.setSystemTime(1000)
    useSessionStore.getState().incrementBellCount('sess-1')
    useSessionStore.getState().clearInferredAsk('sess-1')
    expect(askedAtOf()).toBeUndefined()
  })
})

describe('useSessionStore — when a shown tab cleared its bell', () => {
  setUpAskedAt()

  it('counts a bell after the tab was shown from that bell, not from the earlier one', () => {
    const projectId = useSessionStore.getState().sessions.get('sess-1')!.projectId
    vi.setSystemTime(1000)
    useSessionStore.getState().incrementBellCount('sess-1')
    useSessionStore.getState().setActiveSessionForProject(projectId, 'sess-1', 2000)
    vi.setSystemTime(9000)
    useSessionStore.getState().incrementBellCount('sess-1')
    expect(askedAtOf()).toBe(9000)
  })
})

describe('useSessionStore — when a screen choice started an ask', () => {
  setUpAskedAt()

  it('stamps the moment a choice appears and keeps it while the choice stays', () => {
    vi.setSystemTime(2000)
    useSessionStore.getState().setSessionScreen('sess-1', screenWith(askChoice))
    vi.setSystemTime(9000)
    useSessionStore.getState().setSessionScreen('sess-1', screenWith(askChoice))
    expect(askedAtOf()).toBe(2000)
  })

  it('clears the time when the choice leaves the screen and no bell remains', () => {
    vi.setSystemTime(1000)
    useSessionStore.getState().setSessionScreen('sess-1', screenWith(askChoice))
    useSessionStore.getState().setSessionScreen('sess-1', screenWith(null))
    expect(askedAtOf()).toBeUndefined()
  })

  it('keeps the time of a bell when a choice appears on top of it', () => {
    vi.setSystemTime(1000)
    useSessionStore.getState().incrementBellCount('sess-1')
    vi.setSystemTime(3000)
    useSessionStore.getState().setSessionScreen('sess-1', screenWith(askChoice))
    expect(askedAtOf()).toBe(1000)
  })

  it('keeps the time of a choice when the bell is cleared and the choice remains', () => {
    vi.setSystemTime(1000)
    useSessionStore.getState().setSessionScreen('sess-1', screenWith(askChoice))
    useSessionStore.getState().incrementBellCount('sess-1')
    useSessionStore.getState().clearBellCount('sess-1')
    expect(askedAtOf()).toBe(1000)
  })
})
