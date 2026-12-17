import { describe, it, expect, vi, beforeEach } from 'vitest'

const reveal = vi.hoisted(() => vi.fn())
const recordUse = vi.hoisted(() => vi.fn())
const createFromDraft = vi.hoisted(() => vi.fn())

vi.mock('../../../../src/terminal/navigate-to-session', () => ({ revealSession: reveal }))
vi.mock('../../../../src/usage/record', () => ({ recordUse }))
vi.mock('../../../../src/components/sidebar/create-project', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createFromDraft,
}))

import { startChat, sendFirstMessage } from '../../../../src/terminal/chat'
import {
  noAttachedContext,
  promptWithContext,
} from '../../../../src/components/agent/attached-context'
import { useChatContextStore, type ChatRoot } from '../../../../src/stores/chat-context.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { useSessionStore } from '../../../../src/stores/session.store'
import { useTaskStore } from '../../../../src/stores/task.store'
import { useSettingsStore } from '../../../../src/stores/settings.store'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { electronApiOf } from '../../../../../test-support/src/electron-api'
import {
  projectFixture,
  terminalSessionOf,
  workspaceFixture,
} from '../../../../../test-support/src/renderer-stores'
import { SCRATCH_PROJECT_ID, type Project } from '../../../../../core-shared/src/types/index'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../../core-shared/src/schemas/settings.schema'
import type { ElectronAPI } from '../../../../../core-shared/src/electron-api/api-type'
import { task } from '../home/fixtures'

const api = workspaceFixture({ id: 'ws-api', name: 'api', folderPath: '/repos/api' })
const web = workspaceFixture({ id: 'ws-web', name: 'web', folderPath: '/repos/web' })
const mainCard = (workspaceId: string): Project =>
  projectFixture({ id: `main-${workspaceId}`, workspaceId, gitBranch: 'main', isWorktree: false })

const agents = {
  chatFolder: vi.fn<ElectronAPI['agents']['chatFolder']>(),
  start: vi.fn<ElectronAPI['agents']['start']>(),
  prompt: vi.fn<ElectronAPI['agents']['prompt']>(),
  configGet: vi.fn<ElectronAPI['agents']['configGet']>(),
  setConfig: vi.fn<ElectronAPI['agents']['setConfig']>(),
}
const git = {
  isRepo: vi.fn<ElectronAPI['git']['isRepo']>(),
  listBranches: vi.fn<ElectronAPI['git']['listBranches']>(),
  listWorktrees: vi.fn<ElectronAPI['git']['listWorktrees']>(),
}
const homeBranchName = { get: vi.fn<ElectronAPI['homeBranchName']['get']>() }
const sessions = { suggestName: vi.fn<ElectronAPI['sessions']['suggestName']>() }
const closeSession = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  agents.chatFolder.mockResolvedValue({ data: '/tmp/terminator-chats/c1' })
  agents.start.mockResolvedValue({
    data: { sessionId: 'agent-2', agentId: 'claude', configOptions: [] },
  })
  agents.prompt.mockResolvedValue({ data: { stopReason: 'end_turn' } })
  agents.configGet.mockResolvedValue({ data: [] })
  agents.setConfig.mockResolvedValue({ data: true })
  git.isRepo.mockImplementation(async (path) => ({ isRepo: true, root: path }))
  git.listBranches.mockResolvedValue({ branches: [] })
  git.listWorktrees.mockResolvedValue({ worktrees: [] })
  homeBranchName.get.mockResolvedValue({ text: 'feat/rate-limits' })
  sessions.suggestName.mockReturnValue(new Promise(() => {}))
  vi.stubGlobal('window', {
    electronAPI: electronApiOf({ agents, git, homeBranchName, sessions }),
  })
  useSettingsStore.setState({ globalSettings: DEFAULT_GLOBAL_SETTINGS })
  closeSession.mockResolvedValue(undefined)
  useSessionStore.setState({ ...useSessionStore.getInitialState(), closeSession })
  useChatContextStore.setState({ chats: new Map() })
  useExtensionRegistry.setState(useExtensionRegistry.getInitialState(), true)
  useExtensionRegistry.getState().setActiveGlobalTab('core.home')
})

beforeEach(() => {
  useWorkspaceStore.setState({
    ...useWorkspaceStore.getInitialState(),
    workspaces: [api, web],
    projectsByWorkspaceId: new Map([
      ['ws-api', [mainCard('ws-api')]],
      ['ws-web', [mainCard('ws-web')]],
    ]),
  })
  // As main answers it: the worktree's card joins its repo's cards.
  createFromDraft.mockImplementation(async ({ workspaceId, draft }) => {
    const card = projectFixture({
      id: `wt-${workspaceId}`,
      workspaceId,
      gitBranch: draft.selectedBranch,
      isWorktree: true,
      worktreePath: draft.worktreePath,
    })
    const cards = new Map(useWorkspaceStore.getState().projectsByWorkspaceId)
    cards.set(workspaceId, [...(cards.get(workspaceId) ?? []), card])
    useWorkspaceStore.setState({ projectsByWorkspaceId: cards })
    return card.id
  })
})

beforeEach(() => {
  // As main answers it: the new task joins the list.
  useTaskStore.setState({
    tasks: [],
    create: vi.fn(async (input) => {
      useTaskStore.setState((s) => ({
        tasks: [...s.tasks, task({ ...input, id: 't-1', ticket: input.ticket ?? null })],
      }))
      return true
    }),
  })
})

/** The old chat tab chat-1, with `roots` attached in `mode`. */
function chatWith(roots: ChatRoot[], mode: 'worktree' | 'checkout' = 'worktree'): void {
  useChatContextStore.getState().open('chat-1')
  for (const root of roots) useChatContextStore.getState().attach('chat-1', root)
  useChatContextStore.getState().setMode('chat-1', mode)
}

const apiRoot: ChatRoot = { kind: 'workspace', workspaceId: 'ws-api' }
const webRoot: ChatRoot = { kind: 'workspace', workspaceId: 'ws-web' }

describe('startChat', () => {
  it('starts an agent in a new chat folder under Scratch, shows it and opens its chat', async () => {
    agents.start.mockResolvedValue({
      data: { sessionId: 'chat-1', agentId: 'claude', configOptions: [] },
    })
    expect(await startChat()).toBe('chat-1')
    expect(agents.start).toHaveBeenCalledWith({
      cwd: '/tmp/terminator-chats/c1',
      tab: { projectId: SCRATCH_PROJECT_ID, title: 'Chat' },
    })
    expect(useChatContextStore.getState().chats.get('chat-1')).toEqual({
      roots: [],
      mode: 'worktree',
    })
    expect(useWorkspaceStore.getState().scratchActive).toBe(true)
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBeNull()
    expect(reveal).toHaveBeenCalledWith('chat-1')
  })

  it('starts nothing when no chat folder could be made', async () => {
    agents.chatFolder.mockResolvedValue({ error: 'io', message: 'disk full' })
    expect(await startChat()).toBeNull()
    expect(agents.start).not.toHaveBeenCalled()
  })

  it('opens no chat when the agent did not start', async () => {
    agents.start.mockResolvedValue({ data: null })
    expect(await startChat()).toBeNull()
    expect(useChatContextStore.getState().chats.size).toBe(0)
    expect(useWorkspaceStore.getState().scratchActive).toBe(false)
  })
})

describe('sendFirstMessage — no folders attached', () => {
  it('sends the message to the same chat and forgets its chat entry', async () => {
    chatWith([])
    const images = [{ mimeType: 'image/png', data: 'aGk=' }]
    expect(await sendFirstMessage('chat-1', 'What is a monad?', images)).toBeNull()
    expect(agents.prompt).toHaveBeenCalledWith({
      sessionId: 'chat-1',
      text: 'What is a monad?',
      images,
    })
    expect(agents.start).not.toHaveBeenCalled()
    expect(useChatContextStore.getState().chats.has('chat-1')).toBe(false)
  })
})

/** The chat tab chat-1 in the session list, still named Chat. */
const chatTab = (): void => {
  chatWith([])
  const tab = terminalSessionOf({ id: 'chat-1', projectId: SCRATCH_PROJECT_ID, tabTitle: 'Chat' })
  useSessionStore.setState({ sessions: new Map([['chat-1', tab]]) })
}
const chatTitle = () => useSessionStore.getState().sessions.get('chat-1')?.tabTitle

/** Names tabs from their first prompt set to `on`. */
const nameFromPrompt = (on: boolean): void =>
  useSettingsStore.setState({
    globalSettings: {
      ...DEFAULT_GLOBAL_SETTINGS,
      ui: { ...DEFAULT_GLOBAL_SETTINGS.ui, nameSessionsFromPrompt: on },
    },
  })

const PR_LINK = 'https://github.com/acme/api/pull/490'

describe('sendFirstMessage — names the chat from its first message', () => {
  it('names the tab with a short name at once, then with the suggested one', async () => {
    chatTab()
    const pr = {
      name: 'Add rate limits',
      source: { kind: 'gh' as const, title: 'Add rate limits to the gateway', url: PR_LINK },
    }
    let answer: (reply: { data: typeof pr }) => void = () => {}
    sessions.suggestName.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await sendFirstMessage('chat-1', `Can you look at ${PR_LINK}`)
    expect(chatTitle()).toBe('PR #490')
    expect(sessions.suggestName).toHaveBeenCalledWith({ text: `Can you look at ${PR_LINK}` })
    answer({ data: pr })
    await expect.poll(chatTitle).toBe('Add rate limits')
    expect(useSessionStore.getState().sessions.get('chat-1')?.titleLink).toEqual({
      title: 'Add rate limits to the gateway',
      url: PR_LINK,
    })
  })

  it('never leaves the link itself in the title of a message that starts with one', async () => {
    chatTab()
    await sendFirstMessage('chat-1', 'https://docs.example.com/guides/rate-limits?ref=chat')
    expect(chatTitle()).not.toContain('http')
  })
})

describe('sendFirstMessage — a name suggested after the operator renamed the tab', () => {
  it('keeps the name the operator gave the tab', async () => {
    chatTab()
    let answer: (reply: { data: { name: string; source: { kind: 'prompt' } } }) => void = () => {}
    const reply = new Promise<Parameters<typeof answer>[0]>((resolve) => (answer = resolve))
    sessions.suggestName.mockReturnValue(reply)
    await sendFirstMessage('chat-1', 'Add a per-client rate limit to the gateway')
    useSessionStore.getState().renameSession('chat-1', 'Gateway')
    answer({ data: { name: 'Gateway rate limits', source: { kind: 'prompt' } } })
    await reply
    expect(chatTitle()).toBe('Gateway')
  })
})

describe('sendFirstMessage — a first message of attached context only', () => {
  it('keeps the chat named Chat and asks for no name', async () => {
    chatTab()
    const citation = { entryIndex: 0, quote: 'a monad', comment: 'Explain this' }
    await sendFirstMessage(
      'chat-1',
      promptWithContext('', { ...noAttachedContext, citations: [citation] })
    )
    expect(chatTitle()).toBe('Chat')
    expect(sessions.suggestName).not.toHaveBeenCalled()
  })
})

describe('sendFirstMessage — naming from the first message turned off', () => {
  it('takes the first line of the message as the tab title and asks for no name', async () => {
    nameFromPrompt(false)
    chatTab()
    await sendFirstMessage('chat-1', '  Add a per-client rate limit\nto the gateway')
    expect(chatTitle()).toBe('Add a per-client rate limit')
    expect(sessions.suggestName).not.toHaveBeenCalled()
  })

  it('names the chat for the typed text, not the context attached after it', async () => {
    nameFromPrompt(false)
    chatTab()
    const citation = { entryIndex: 0, quote: 'a monad', comment: 'Explain this' }
    const text = promptWithContext('', { ...noAttachedContext, citations: [citation] })
    await sendFirstMessage('chat-1', text)
    expect(chatTitle()).toBe('Chat')
  })

  it('cuts a long first line to 80 characters', async () => {
    nameFromPrompt(false)
    chatTab()
    await sendFirstMessage('chat-1', 'x'.repeat(81))
    expect(chatTitle()).toBe('x'.repeat(80))
  })
})

describe('sendFirstMessage — two workspaces on one new branch', () => {
  it('makes a worktree in each, starts in the first with the second beside it, and prompts', async () => {
    chatWith([apiRoot, webRoot])
    expect(await sendFirstMessage('chat-1', 'Add rate limits')).toBeNull()
    expect(createFromDraft.mock.calls.map(([request]) => request.draft.worktreePath)).toEqual([
      '/repos/api/.worktrees/feat/rate-limits',
      '/repos/web/.worktrees/feat/rate-limits',
    ])
    expect(agents.start).toHaveBeenCalledWith({
      cwd: '/repos/api/.worktrees/feat/rate-limits',
      additionalDirectories: ['/repos/web/.worktrees/feat/rate-limits'],
      tab: { projectId: 'wt-ws-api', title: 'Add rate limits' },
    })
    expect(agents.prompt).toHaveBeenCalledWith({ sessionId: 'agent-2', text: 'Add rate limits' })
    expect(reveal).toHaveBeenCalledWith('agent-2')
  })
})

describe('sendFirstMessage — two workspaces on one new branch, afterwards', () => {
  it('records one task with a lane per workspace, then closes the old chat tab', async () => {
    chatWith([apiRoot, webRoot])
    await sendFirstMessage('chat-1', 'Add rate limits\nto every public route')
    expect(useTaskStore.getState().tasks.map(({ title, lanes }) => ({ title, lanes }))).toEqual([
      {
        title: 'Add rate limits',
        lanes: [
          { repoRoot: '/repos/api', branch: 'feat/rate-limits' },
          { repoRoot: '/repos/web', branch: 'feat/rate-limits' },
        ],
      },
    ])
    expect(closeSession).toHaveBeenCalledWith('chat-1')
    expect(useChatContextStore.getState().chats.has('chat-1')).toBe(false)
  })
})

describe('sendFirstMessage — a branch that is taken', () => {
  it('returns the problem and starts nothing', async () => {
    git.listWorktrees.mockImplementation(async (root) => ({
      worktrees:
        root === '/repos/web'
          ? [
              {
                path: '/elsewhere',
                branch: 'feat/rate-limits',
                isMain: false,
                head: 'abc',
                detached: false,
                prunable: false,
                locked: false,
              },
            ]
          : [],
    }))
    chatWith([apiRoot, webRoot])
    expect(await sendFirstMessage('chat-1', 'Add rate limits')).toBe(
      'feat/rate-limits is already checked out in /elsewhere. Use another branch name.'
    )
    expect(createFromDraft).not.toHaveBeenCalled()
    expect(agents.start).not.toHaveBeenCalled()
    expect(useChatContextStore.getState().chats.has('chat-1')).toBe(true)
  })
})

const LEFTOVER_FOLDER = '/repos/api/.worktrees/feat/rate-limits'

describe('sendFirstMessage — a leftover folder is in the way', () => {
  const refuseWithLeftover = (): void => {
    createFromDraft.mockResolvedValueOnce({
      field: 'form',
      message: 'Worktree error: WorktreeError: folder',
      reason: 'leftover',
    })
  }

  it('returns the leftover line and keeps what Remove needs on the chat', async () => {
    refuseWithLeftover()
    chatWith([apiRoot])
    expect(await sendFirstMessage('chat-1', 'Add rate limits')).toBe(
      'api already has a folder at .worktrees/feat/rate-limits from a setup that did not finish. Remove it, then send again.'
    )
    expect(useChatContextStore.getState().chats.get('chat-1')?.leftover).toEqual({
      repoRoot: '/repos/api',
      worktreePath: LEFTOVER_FOLDER,
      branch: 'feat/rate-limits',
    })
  })

  it('forgets the leftover when the message is sent again', async () => {
    refuseWithLeftover()
    chatWith([apiRoot])
    await sendFirstMessage('chat-1', 'Add rate limits')
    expect(await sendFirstMessage('chat-1', 'Add rate limits')).toBeNull()
    expect(useChatContextStore.getState().chats.get('chat-1')?.leftover).toBeUndefined()
  })
})

describe('sendFirstMessage — while a worktree is set up', () => {
  it('names what is being set up until the workspace is done', async () => {
    let finish: (projectId: string) => void = () => undefined
    let asked: () => void = () => undefined
    const askedForWorktree = new Promise<void>((resolve) => (asked = resolve))
    createFromDraft.mockImplementationOnce(() => {
      asked()
      return new Promise<string>((resolve) => (finish = resolve))
    })
    chatWith([apiRoot])
    const sending = sendFirstMessage('chat-1', 'Add rate limits')
    await askedForWorktree
    expect(useChatContextStore.getState().chats.get('chat-1')?.settingUp).toEqual({
      branch: 'feat/rate-limits',
      workspaceName: 'api',
      worktreePath: LEFTOVER_FOLDER,
    })
    finish('main-ws-api')
    await sending
    expect(useChatContextStore.getState().chats.get('chat-1')?.settingUp).toBeUndefined()
  })
})

describe('sendFirstMessage — a worktree setup that failed', () => {
  it('stops naming it', async () => {
    createFromDraft.mockResolvedValueOnce({
      field: 'form',
      message: 'Worktree error: x',
      reason: 'timeout',
    })
    chatWith([apiRoot])
    await sendFirstMessage('chat-1', 'Add rate limits')
    expect(useChatContextStore.getState().chats.get('chat-1')?.settingUp).toBeUndefined()
  })
})

describe('sendFirstMessage — a worktree setup that threw', () => {
  it('stops naming it', async () => {
    createFromDraft.mockRejectedValueOnce(new Error('IPC gone'))
    chatWith([apiRoot])
    await sendFirstMessage('chat-1', 'Add rate limits').catch(() => undefined)
    expect(useChatContextStore.getState().chats.get('chat-1')?.settingUp).toBeUndefined()
  })
})

describe('sendFirstMessage — the repos’ own checkouts', () => {
  it('starts in the repos’ own folders, with no worktree and no task', async () => {
    chatWith([apiRoot, webRoot], 'checkout')
    expect(await sendFirstMessage('chat-1', 'Explain the auth flow')).toBeNull()
    expect(agents.start).toHaveBeenCalledWith({
      cwd: '/repos/api',
      additionalDirectories: ['/repos/web'],
      tab: { projectId: 'main-ws-api', title: 'Explain the auth flow' },
    })
    expect(createFromDraft).not.toHaveBeenCalled()
    expect(useTaskStore.getState().tasks).toEqual([])
  })
})

describe('sendFirstMessage — a plain folder first', () => {
  it('starts in the folder under Scratch, with no additional folders when it is the only one', async () => {
    chatWith([{ kind: 'folder', path: '/Users/me/notes' }])
    expect(await sendFirstMessage('chat-1', 'Tidy these notes')).toBeNull()
    expect(agents.start).toHaveBeenCalledWith({
      cwd: '/Users/me/notes',
      tab: { projectId: SCRATCH_PROJECT_ID, title: 'Tidy these notes' },
    })
    expect(closeSession).toHaveBeenCalledWith('chat-1')
  })
})

describe('sendFirstMessage — the agent refuses to start', () => {
  it('says the agent could not be started and keeps the old chat tab', async () => {
    agents.start.mockResolvedValue({ data: null })
    chatWith([apiRoot, { kind: 'folder', path: '/Users/me/notes' }], 'checkout')
    expect(await sendFirstMessage('chat-1', 'Explain the auth flow')).toBe(
      'The agent could not be started.'
    )
    expect(agents.prompt).not.toHaveBeenCalled()
    expect(closeSession).not.toHaveBeenCalled()
    expect(useChatContextStore.getState().chats.has('chat-1')).toBe(true)
  })

  it("says the agent's own reason when it gave one", async () => {
    agents.start.mockResolvedValue({
      error: 'START_FAILED',
      message: 'OpenCode can work in one folder only.',
    })
    chatWith([apiRoot, { kind: 'folder', path: '/Users/me/notes' }], 'checkout')
    expect(await sendFirstMessage('chat-1', 'Explain the auth flow')).toBe(
      'OpenCode can work in one folder only.'
    )
  })
})

describe('sendFirstMessage — sent again before it answered', () => {
  it('starts nothing the second time and says the chat is still starting', async () => {
    let name: (reply: { text: string }) => void = () => {}
    homeBranchName.get.mockReturnValue(new Promise((resolve) => (name = resolve)))
    chatWith([apiRoot, webRoot])
    const first = sendFirstMessage('chat-1', 'Add rate limits')
    expect(await sendFirstMessage('chat-1', 'Add rate limits')).toBe(
      'Still starting this chat. Wait a moment.'
    )
    name({ text: 'feat/rate-limits' })
    expect(await first).toBeNull()
    expect(agents.start).toHaveBeenCalledOnce()
  })
})

describe('sendFirstMessage — tried again after a repo failed', () => {
  it('keeps the branch it named, so the worktrees already made are used', async () => {
    const real = createFromDraft.getMockImplementation()!
    createFromDraft.mockImplementationOnce(real)
    createFromDraft.mockImplementationOnce(async () => new Error('Worktree error: locked'))
    chatWith([apiRoot, webRoot])
    expect(await sendFirstMessage('chat-1', 'Add rate limits')).not.toBeNull()
    homeBranchName.get.mockResolvedValue({ text: 'feat/another-name' })
    expect(await sendFirstMessage('chat-1', 'Add rate limits')).toBeNull()
    const made = createFromDraft.mock.calls.map(([i]) => [i.workspaceId, i.draft.selectedBranch])
    expect(made).toEqual([
      ['ws-api', 'feat/rate-limits'],
      ['ws-web', 'feat/rate-limits'],
      ['ws-web', 'feat/rate-limits'],
    ])
  })
})

/** A picker with `name` as its id, showing `current` among `values`. */
type Picker =
  Awaited<ReturnType<ElectronAPI['agents']['configGet']>> extends infer R
    ? R extends { data: infer D }
      ? D extends (infer O)[]
        ? O
        : never
      : never
    : never
const picker = (id: string, current: string, values: string[]): Picker => ({
  id,
  name: id,
  currentValue: current,
  options: values.map((value) => ({ value, name: value })),
})

/** A chat on a folder whose pickers show `before`; the agent it starts shows `after`, and its
 * options follow each pick it takes, as main's would. `rebuild` stands in for an agent whose
 * lists change after a pick, such as a different agent offering other models. */
function chatPickedWith(
  before: Picker[],
  after: Picker[],
  rebuild: (options: Picker[]) => Picker[] = (options) => options
): void {
  chatWith([{ kind: 'folder', path: '/Users/me/notes' }])
  let current = after
  agents.configGet.mockImplementation(async ({ sessionId }: { sessionId: string }) => ({
    data: sessionId === 'chat-1' ? before : current,
  }))
  agents.setConfig.mockImplementation(async ({ configId, value }: SetConfig) => {
    const took = current.map((o) => (o.id === configId ? { ...o, currentValue: value } : o))
    current = rebuild(took)
    return { data: true }
  })
  agents.start.mockResolvedValue({
    data: { sessionId: 'agent-2', agentId: 'claude', configOptions: after },
  })
}

type SetConfig = { sessionId: string; configId: string; value: string }

const modelAndEffort = (model: string, effort: string): Picker[] => [
  picker('model', model, ['opus', 'haiku']),
  picker('effort', effort, ['high', 'low']),
]

describe('sendFirstMessage — picks changed in the empty chat', () => {
  it('sets the changed model and effort on the new session before its prompt', async () => {
    chatPickedWith(modelAndEffort('haiku', 'low'), modelAndEffort('opus', 'high'))
    expect(await sendFirstMessage('chat-1', 'Tidy these notes')).toBeNull()
    expect(agents.configGet).toHaveBeenCalledWith({ sessionId: 'chat-1' })
    expect(agents.setConfig.mock.calls).toEqual([
      [{ sessionId: 'agent-2', configId: 'model', value: 'haiku' }],
      [{ sessionId: 'agent-2', configId: 'effort', value: 'low' }],
    ])
    const lastSet = Math.max(...agents.setConfig.mock.invocationCallOrder)
    expect(agents.prompt.mock.invocationCallOrder[0]).toBeGreaterThan(lastSet)
  })

  it('sets nothing when the new session already shows the same picks', async () => {
    chatPickedWith(modelAndEffort('opus', 'high'), modelAndEffort('opus', 'high'))
    await sendFirstMessage('chat-1', 'Tidy these notes')
    expect(agents.setConfig).not.toHaveBeenCalled()
  })
})

describe('sendFirstMessage — an agent pick that changes the other lists', () => {
  it('picks the model against the list the new agent offers, not the one it started with', async () => {
    const workerModels = (options: Picker[]): Picker[] =>
      options.map((o) => (o.id === 'model' ? picker('model', 'opus', ['opus', 'haiku']) : o))
    chatPickedWith(
      [picker('agent', 'at:worker', ['default', 'at:worker']), picker('model', 'haiku', ['haiku'])],
      [picker('agent', 'default', ['default', 'at:worker']), picker('model', 'opus', ['opus'])],
      workerModels
    )
    await sendFirstMessage('chat-1', 'Tidy these notes')
    expect(agents.setConfig.mock.calls).toEqual([
      [{ sessionId: 'agent-2', configId: 'agent', value: 'at:worker' }],
      [{ sessionId: 'agent-2', configId: 'model', value: 'haiku' }],
    ])
  })
})

describe('sendFirstMessage — picks the new session cannot take', () => {
  it('skips a value the new session does not offer, and still sends the message', async () => {
    chatPickedWith(
      [picker('model', 'haiku', ['opus', 'haiku'])],
      [picker('model', 'opus', ['opus'])]
    )
    expect(await sendFirstMessage('chat-1', 'Tidy these notes')).toBeNull()
    expect(agents.setConfig).not.toHaveBeenCalled()
    expect(agents.prompt).toHaveBeenCalledTimes(1)
  })

  it('still sends the message when the new session refuses a pick', async () => {
    chatPickedWith(modelAndEffort('haiku', 'high'), modelAndEffort('opus', 'high'))
    agents.setConfig.mockResolvedValue({ error: 'refused', message: 'no' })
    expect(await sendFirstMessage('chat-1', 'Tidy these notes')).toBeNull()
    expect(agents.prompt).toHaveBeenCalledTimes(1)
  })
})

describe('startChat — a chat closed before its first message', () => {
  it('forgets its chat entry', async () => {
    agents.start.mockResolvedValue({
      data: { sessionId: 'chat-1', agentId: 'claude', configOptions: [] },
    })
    await startChat()
    const tab = terminalSessionOf({ id: 'chat-1', projectId: SCRATCH_PROJECT_ID })
    useSessionStore.setState({ sessions: new Map([['chat-1', tab]]) })
    expect(useChatContextStore.getState().chats.has('chat-1')).toBe(true)
    useSessionStore.setState({ sessions: new Map() })
    expect(useChatContextStore.getState().chats.has('chat-1')).toBe(false)
  })
})
