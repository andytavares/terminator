import { describe, it, expect, vi, beforeEach } from 'vitest'

const create = vi.hoisted(() => vi.fn())
const navigate = vi.hoisted(() => vi.fn())

vi.mock('../../../../src/terminal/session-controller', () => ({
  createTerminalSession: create,
}))
vi.mock('../../../../src/terminal/navigate-to-session', () => ({
  revealSession: navigate,
}))

import {
  startSessionInBranch,
  startScratchSession,
  startAgentInBranch,
  startGlobalPrompt,
  resumeSession,
} from '../../../../src/terminal/start-session'
import { electronApiOf } from '../../../../../test-support/src/electron-api'
import { fact } from '../sidebar/fixtures/facts'
import { SCRATCH_PROJECT_ID } from '../../../../../core-shared/src/types/index'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { useSettingsStore } from '../../../../src/stores/settings.store'
import { useSessionStore } from '../../../../src/stores/session.store'
import { useSessionRecordsStore } from '../../../../src/stores/session-records.store'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../../core-shared/src/schemas/settings.schema'
import {
  projectFixture,
  seedStore,
  terminalSessionOf,
  workspaceFixture,
  type SeededStore,
} from '../../../../../test-support/src/renderer-stores'

/** The global scrollback, and the one repo w1 sets for itself. */
const GLOBAL_SCROLLBACK = 4242
const REPO_SCROLLBACK = 5151

const repo = workspaceFixture({ id: 'w1', name: 'Repo', folderPath: '/code/repo' })
let records: SeededStore<typeof useSessionRecordsStore>
const closeSession = vi.fn()

/** Repo w1 with its main checkout p1 and its worktree p2. */
function seedWorkspaces(): void {
  useWorkspaceStore.setState({
    ...useWorkspaceStore.getInitialState(),
    workspaces: [repo],
    activeWorkspaceId: 'w1',
    projectsByWorkspaceId: new Map([
      [
        'w1',
        [
          projectFixture({ id: 'p1', workspaceId: 'w1', name: 'main' }),
          projectFixture({
            id: 'p2',
            workspaceId: 'w1',
            name: 'worktree',
            worktreePath: '/code/repo-wt',
          }),
        ],
      ],
    ]),
  })
}

/** The global scrollback, overridden by w1. */
function seedSettings(): void {
  useSettingsStore.setState({
    ...useSettingsStore.getInitialState(),
    globalSettings: {
      ...DEFAULT_GLOBAL_SETTINGS,
      terminal: { ...DEFAULT_GLOBAL_SETTINGS.terminal, scrollbackLimit: GLOBAL_SCROLLBACK },
    },
    workspaceSettings: new Map([
      [
        'w1',
        {
          workspaceId: 'w1',
          overrides: { terminal: { scrollbackLimit: REPO_SCROLLBACK } },
          extensions: {},
        },
      ],
    ]),
  })
}

beforeEach(() => {
  create.mockResolvedValue('new-session')
  seedWorkspaces()
  seedSettings()
  useExtensionRegistry.setState(useExtensionRegistry.getInitialState(), true)
  useExtensionRegistry.getState().setActiveGlobalTab('core.home')
  // Closing a terminal and moving a record both reach the main process.
  closeSession.mockResolvedValue(undefined)
  useSessionStore.setState({ ...useSessionStore.getInitialState(), closeSession })
  records = seedStore(useSessionRecordsStore)
  records.transfer.mockResolvedValue(true)
})

describe('startSessionInBranch', () => {
  it("starts a terminal in the branch's own checkout and shows it", async () => {
    await startSessionInBranch('p2')
    expect(create).toHaveBeenCalledWith({
      projectId: 'p2',
      type: 'human',
      title: '',
      cwd: '/code/repo-wt',
      scrollbackLimit: REPO_SCROLLBACK,
    })
    expect(navigate).toHaveBeenCalledWith('new-session')
  })

  it("falls back to the repo's folder for a branch with no checkout of its own", async () => {
    await startSessionInBranch('p1')
    expect(create).toHaveBeenCalledWith({
      projectId: 'p1',
      type: 'human',
      title: '',
      cwd: '/code/repo',
      scrollbackLimit: REPO_SCROLLBACK,
    })
  })
})

describe("startSessionInBranch — falls back to the home directory when the branch's repo has gone", () => {
  it("falls back to the home directory when the branch's repo has gone", async () => {
    useWorkspaceStore.setState({ workspaces: [] })
    await startSessionInBranch('p1')
    expect(create).toHaveBeenCalledWith({
      projectId: 'p1',
      type: 'human',
      title: '',
      cwd: '~',
      scrollbackLimit: REPO_SCROLLBACK,
    })
  })

  it('does nothing for a branch that has gone', async () => {
    await startSessionInBranch('gone')
    expect(create).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('stays put when the terminal cannot start', async () => {
    create.mockRejectedValueOnce(new Error('CWD_MISSING'))
    await startSessionInBranch('p1')
    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('startScratchSession', () => {
  it('opens in the home folder, whichever workspace is active, and leaves Home for it', async () => {
    await startScratchSession()
    expect(create).toHaveBeenCalledWith({
      projectId: SCRATCH_PROJECT_ID,
      type: 'human',
      title: 'Scratch',
      cwd: '~',
      scrollbackLimit: REPO_SCROLLBACK,
    })
    expect(useWorkspaceStore.getState().scratchActive).toBe(true)
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBeNull()
  })

  it('returns the new session id and shows and focuses that terminal', async () => {
    expect(await startScratchSession()).toBe('new-session')
    expect(navigate).toHaveBeenCalledWith('new-session')
  })

  it('resolves settings globally when no repo is active', async () => {
    useWorkspaceStore.setState({ activeWorkspaceId: null })
    await startScratchSession()
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: '~', scrollbackLimit: GLOBAL_SCROLLBACK })
    )
  })
})

describe('startScratchSession — naming', () => {
  it('names a second scratch terminal so the two rows differ', async () => {
    useSessionStore.setState({
      sessions: new Map([
        ['s1', terminalSessionOf({ id: 's1', projectId: SCRATCH_PROJECT_ID, tabTitle: 'Scratch' })],
      ]),
    })
    await startScratchSession()
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ title: 'Scratch 2' }))
  })

  it('reuses a name that has been freed', async () => {
    useSessionStore.setState({
      sessions: new Map([
        [
          's2',
          terminalSessionOf({ id: 's2', projectId: SCRATCH_PROJECT_ID, tabTitle: 'Scratch 2' }),
        ],
      ]),
    })
    await startScratchSession()
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ title: 'Scratch' }))
  })
})

describe('startScratchSession — stays on Home when the scratch terminal cannot start', () => {
  it('returns null and stays on Home', async () => {
    create.mockRejectedValueOnce(new Error('nope'))
    expect(await startScratchSession()).toBeNull()
    expect(navigate).not.toHaveBeenCalled()
    expect(useWorkspaceStore.getState().scratchActive).toBe(false)
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.home')
  })
})

const conversation = {
  agentId: 'claude',
  transport: 'tui' as const,
  sessionId: 'conv-1',
  transcriptPath: '/t/conv-1.jsonl',
  cwd: '/code/repo-wt',
  branch: null,
  capturedAt: '2026-09-15T18:00:00.000Z',
}

const stopped = (patch = {}) =>
  fact({
    sessionId: 'old',
    name: 'claude',
    state: 'exited',
    agent: conversation,
    resumable: true,
    snapshot: { ...fact().snapshot, sessionId: 'old', projectId: 'p1' },
    ...patch,
  })

/** The hooks every "resumeSession" describe registers. */
function setUpResumeSession(): void {
  beforeEach(() => {
    useSessionStore.setState({
      sessions: new Map([['old', terminalSessionOf({ id: 'old', projectId: 'p1' })]]),
    })
  })
}

describe('resumeSession', () => {
  setUpResumeSession()

  it('opens a terminal that carries the conversation on, where it ran', async () => {
    await resumeSession(stopped())
    expect(create).toHaveBeenCalledWith({
      projectId: 'p1',
      type: 'human',
      title: '',
      cwd: '/code/repo-wt',
      scrollbackLimit: REPO_SCROLLBACK,
      initialCommand: 'claude --resume conv-1',
    })
    expect(navigate).toHaveBeenCalledWith('new-session')
  })

  it('moves the old session’s context onto the resumed one, then closes it', async () => {
    await resumeSession(stopped())
    expect(records.transfer).toHaveBeenCalledWith(
      'old',
      expect.objectContaining({ sessionId: 'new-session' })
    )
    expect(closeSession).toHaveBeenCalledWith('old')
    expect(records.transfer.mock.invocationCallOrder[0]).toBeLessThan(
      closeSession.mock.invocationCallOrder[0]
    )
  })
})

const startAgent = vi.fn()
const promptAgent = vi.fn()

/** The hooks every "startAgentInBranch" describe registers. */
function setUpAgentStubs(): void {
  beforeEach(() => {
    startAgent.mockReset().mockResolvedValue({ data: { sessionId: 'agent-1', agentId: 'claude' } })
    promptAgent.mockReset().mockReturnValue(new Promise(() => undefined))
    vi.stubGlobal('window', {
      electronAPI: electronApiOf({ agents: { start: startAgent, prompt: promptAgent } }),
    })
  })
}

describe('startAgentInBranch', () => {
  setUpAgentStubs()

  it("starts the agent as a tab in the branch's checkout, prompts it without waiting, and shows it", async () => {
    const sessionId = await startAgentInBranch({
      projectId: 'p2',
      title: 'TAV-1',
      prompt: 'Work on TAV-1',
      agentId: 'opencode',
    })
    expect(startAgent).toHaveBeenCalledWith({
      agentId: 'opencode',
      cwd: '/code/repo-wt',
      tab: { projectId: 'p2', title: 'TAV-1' },
    })
    expect(promptAgent).toHaveBeenCalledWith({ sessionId: 'agent-1', text: 'Work on TAV-1' })
    expect(navigate).toHaveBeenCalledWith('agent-1')
    expect(sessionId).toBe('agent-1')
  })
})

const unattended = {
  settingsPath: '/data/scheduled-runs/settings.json',
  systemPromptPath: '/data/scheduled-runs/system-prompt.md',
  systemPrompt: 'Nobody is watching.',
}
const unattendedMeta = {
  systemPrompt: { append: 'Nobody is watching.' },
  claudeCode: { options: { settings: '/data/scheduled-runs/settings.json' } },
}

describe('a scheduled run starts with its settings and system prompt', () => {
  setUpAgentStubs()

  it('hands them to an agent on a branch as session meta', async () => {
    await startAgentInBranch({ projectId: 'p2', title: 'Agent', prompt: 'x', unattended })
    expect(startAgent).toHaveBeenCalledWith(expect.objectContaining({ agentMeta: unattendedMeta }))
  })

  it('hands them to a global agent as session meta', async () => {
    await startGlobalPrompt({ text: 'Sum up', runAs: 'agent', unattended })
    expect(startAgent).toHaveBeenCalledWith(expect.objectContaining({ agentMeta: unattendedMeta }))
  })

  // The Claude adapter reads its start mode only from the operator's settings, never from the
  // settings file in the meta, so the run asks for auto mode itself.
  it('starts an agent on a branch in auto mode', async () => {
    await startAgentInBranch({ projectId: 'p2', title: 'Agent', prompt: 'x', unattended })
    expect(startAgent).toHaveBeenCalledWith(expect.objectContaining({ mode: 'auto' }))
  })

  it('starts a global agent in auto mode', async () => {
    await startGlobalPrompt({ text: 'Sum up', runAs: 'agent', unattended })
    expect(startAgent).toHaveBeenCalledWith(expect.objectContaining({ mode: 'auto' }))
  })

  it('types them as flags for global Claude in a terminal', async () => {
    await startGlobalPrompt({ text: 'Sum up', runAs: 'claude-terminal', unattended })
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        initialCommand:
          "claude --settings '/data/scheduled-runs/settings.json' --append-system-prompt-file '/data/scheduled-runs/system-prompt.md' 'Sum up'",
      })
    )
  })
})

describe('a scheduled run starts in the background', () => {
  setUpAgentStubs()

  it('leaves the screen alone for an agent on a branch', async () => {
    await startAgentInBranch({ projectId: 'p2', title: 'Agent', prompt: 'x', unattended })
    expect(navigate).not.toHaveBeenCalled()
  })

  it('leaves Scratch and the screen alone for a global agent', async () => {
    useWorkspaceStore.setState({ scratchActive: false })
    expect(await startGlobalPrompt({ text: 'Sum up', runAs: 'agent', unattended })).toBe('agent-1')
    expect(useWorkspaceStore.getState().scratchActive).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('opens a global terminal without making it the active tab', async () => {
    await startGlobalPrompt({ text: 'Sum up', runAs: 'claude-terminal', unattended })
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ background: true }))
    expect(navigate).not.toHaveBeenCalled()
  })

  it('opens a terminal on a branch without showing it', async () => {
    await startSessionInBranch('p2', 'claude x', true)
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ background: true }))
    expect(navigate).not.toHaveBeenCalled()
  })
})

describe("a scheduled run's agent tab stays out of the lists", () => {
  setUpAgentStubs()

  it('asks for an agent tab on a branch that stays out of the lists', async () => {
    await startAgentInBranch({ projectId: 'p2', title: 'Agent', prompt: 'x', unattended })
    expect(startAgent).toHaveBeenCalledWith(
      expect.objectContaining({ tab: { projectId: 'p2', title: 'Agent', hidden: true } })
    )
  })

  it('asks for a global agent tab that stays out of the lists', async () => {
    await startGlobalPrompt({ text: 'Sum up', runAs: 'agent', unattended })
    expect(startAgent).toHaveBeenCalledWith(
      expect.objectContaining({ tab: expect.objectContaining({ hidden: true }) })
    )
  })
})

describe('startAgentInBranch — without a prompt or an agent', () => {
  setUpAgentStubs()

  it('sends no prompt when there is none', async () => {
    await startAgentInBranch({ projectId: 'p1', title: 'Agent', prompt: null })
    expect(promptAgent).not.toHaveBeenCalled()
  })

  it('shows nothing when the agent does not start', async () => {
    startAgent.mockResolvedValue({ data: null })
    expect(await startAgentInBranch({ projectId: 'p1', title: 'Agent', prompt: 'x' })).toBeNull()
    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('startGlobalPrompt — an agent', () => {
  setUpAgentStubs()

  it('starts the agent in the home folder as a Scratch tab, prompts it and shows Scratch', async () => {
    const sessionId = await startGlobalPrompt({ text: 'Sum up the PRs', runAs: 'agent' })
    expect(startAgent).toHaveBeenCalledWith({
      cwd: '~',
      tab: { projectId: SCRATCH_PROJECT_ID, title: 'Agent' },
    })
    expect(promptAgent).toHaveBeenCalledWith({ sessionId: 'agent-1', text: 'Sum up the PRs' })
    expect(useWorkspaceStore.getState().scratchActive).toBe(true)
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBeNull()
    expect(navigate).toHaveBeenCalledWith('agent-1')
    expect(sessionId).toBe('agent-1')
  })

  it('shows nothing when the agent does not start', async () => {
    startAgent.mockResolvedValue({ data: null })
    expect(await startGlobalPrompt({ text: 'x', runAs: 'agent', agentId: 'opencode' })).toBeNull()
    expect(useWorkspaceStore.getState().scratchActive).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('startGlobalPrompt — Claude in a terminal', () => {
  it('types the claude line in a Scratch terminal in the home folder', async () => {
    const sessionId = await startGlobalPrompt({ text: 'Sum up', runAs: 'claude-terminal' })
    expect(create).toHaveBeenCalledWith({
      projectId: SCRATCH_PROJECT_ID,
      type: 'human',
      title: '',
      cwd: '~',
      scrollbackLimit: REPO_SCROLLBACK,
      initialCommand: "claude 'Sum up'",
    })
    expect(navigate).toHaveBeenCalledWith('new-session')
    expect(sessionId).toBe('new-session')
  })

  it('starts nothing when the line would be too long to type', async () => {
    expect(await startGlobalPrompt({ text: 'x'.repeat(2000), runAs: 'claude-terminal' })).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })

  it('stays put when the terminal cannot start', async () => {
    create.mockRejectedValueOnce(new Error('nope'))
    expect(await startGlobalPrompt({ text: 'Sum up', runAs: 'claude-terminal' })).toBeNull()
    expect(useWorkspaceStore.getState().scratchActive).toBe(false)
  })
})

const resumeStart = vi.fn()
const tabConversation = {
  agentId: 'opencode',
  transport: 'acp' as const,
  sessionId: 'acp-1',
  transcriptPath: null,
  cwd: '/code/repo-wt',
  branch: null,
  capturedAt: '2026-09-15T18:00:00.000Z',
}
const stoppedTab = () =>
  stopped({
    agent: tabConversation,
    snapshot: { ...fact().snapshot, sessionId: 'old', projectId: 'p1', tabTitle: 'Fix login' },
  })

/** The hooks every agent tab "resumeSession" describe registers. */
function setUpResumeTab(): void {
  setUpResumeSession()
  beforeEach(() => {
    resumeStart.mockReset().mockResolvedValue({ data: { sessionId: 'acp-1', agentId: 'opencode' } })
    vi.stubGlobal('window', { electronAPI: electronApiOf({ agents: { start: resumeStart } }) })
  })
}

describe('resumeSession — a conversation run in an agent tab', () => {
  setUpResumeTab()

  it('starts the agent with the session to resume and a tab, not a terminal', async () => {
    await resumeSession(stoppedTab())
    expect(resumeStart).toHaveBeenCalledWith({
      agentId: 'opencode',
      cwd: '/code/repo-wt',
      resume: 'acp-1',
      tab: { projectId: 'p1', title: 'Fix login' },
    })
    expect(create).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith('acp-1')
  })

  it('starts the agent in the folders it worked in beside its own', async () => {
    const facts = stoppedTab()
    await resumeSession({
      ...facts,
      agent: { ...tabConversation, additionalDirectories: ['/code/web'] },
    })
    expect(resumeStart).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: '/code/repo-wt', additionalDirectories: ['/code/web'] })
    )
  })
})

describe('resumeSession — an agent tab, moving context', () => {
  setUpResumeTab()

  it('moves the context onto the new tab, then closes the old one', async () => {
    await resumeSession(stoppedTab())
    expect(records.transfer).toHaveBeenCalledWith(
      'old',
      expect.objectContaining({ sessionId: 'acp-1' })
    )
    expect(closeSession).toHaveBeenCalledWith('old')
  })

  it('leaves the old session as it was when the agent does not start', async () => {
    resumeStart.mockResolvedValue({ data: null })
    await resumeSession(stoppedTab())
    expect(records.transfer).not.toHaveBeenCalled()
    expect(closeSession).not.toHaveBeenCalled()
  })
})

describe('resumeSession — closes nothing for a session whose terminal has already gone', () => {
  setUpResumeSession()

  it('closes nothing for a session whose terminal has already gone', async () => {
    useSessionStore.setState({ sessions: new Map() })
    await resumeSession(stopped({ isClosed: true }))
    expect(records.transfer).toHaveBeenCalled()
    expect(closeSession).not.toHaveBeenCalled()
  })

  it('does nothing at all for a session that cannot be resumed', async () => {
    await resumeSession(stopped({ resumable: false }))
    expect(create).not.toHaveBeenCalled()
    expect(records.transfer).not.toHaveBeenCalled()
    expect(closeSession).not.toHaveBeenCalled()
  })

  it('leaves the old session alone when the terminal will not open', async () => {
    create.mockRejectedValueOnce(new Error('CWD_MISSING'))
    await resumeSession(stopped())
    expect(records.transfer).not.toHaveBeenCalled()
    expect(closeSession).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })
})
