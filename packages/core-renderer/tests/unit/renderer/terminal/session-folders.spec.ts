import { describe, it, expect, vi, beforeEach } from 'vitest'

const recordUse = vi.hoisted(() => vi.fn())
const createFromDraft = vi.hoisted(() => vi.fn())

vi.mock('../../../../src/usage/record', () => ({ recordUse }))
vi.mock('../../../../src/components/sidebar/create-project', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createFromDraft,
}))

import { addToSession, removeFromSession } from '../../../../src/terminal/session-folders'
import { useSessionFoldersStore } from '../../../../src/stores/session-folders.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { useSessionStore } from '../../../../src/stores/session.store'
import { useTaskStore } from '../../../../src/stores/task.store'
import { electronApiOf } from '../../../../../test-support/src/electron-api'
import {
  projectFixture,
  terminalSessionOf,
  workspaceFixture,
} from '../../../../../test-support/src/renderer-stores'
import { SCRATCH_PROJECT_ID } from '../../../../../core-shared/src/types/index'
import type { AgentFolders } from '../../../../../core-shared/src/schemas/agents.schema'
import type { ChatRoot } from '../../../../src/stores/chat-context.store'
import type { ElectronAPI } from '../../../../../core-shared/src/electron-api/api-type'
import { task } from '../home/fixtures'

const api = workspaceFixture({ id: 'ws-api', name: 'api', folderPath: '/repos/api' })
const web = workspaceFixture({ id: 'ws-web', name: 'web', folderPath: '/repos/web' })
const docs = workspaceFixture({ id: 'ws-docs', name: 'docs', folderPath: '/repos/docs' })
const API_TREE = '/repos/api/.worktrees/feat-limits'

const mainCard = (workspaceId: string) =>
  projectFixture({ id: `main-${workspaceId}`, workspaceId, gitBranch: 'main', isWorktree: false })
const apiTreeCard = projectFixture({
  id: 'wt-api',
  workspaceId: 'ws-api',
  gitBranch: 'feat/limits',
  isWorktree: true,
  worktreePath: API_TREE,
})

const webRoot: ChatRoot = { kind: 'workspace', workspaceId: 'ws-web' }
const docsRoot: ChatRoot = { kind: 'workspace', workspaceId: 'ws-docs' }

const agents = {
  foldersGet: vi.fn<ElectronAPI['agents']['foldersGet']>(),
  setFolders: vi.fn<ElectronAPI['agents']['setFolders']>(),
}
const git = {
  isRepo: vi.fn<ElectronAPI['git']['isRepo']>(),
  listBranches: vi.fn<ElectronAPI['git']['listBranches']>(),
  listWorktrees: vi.fn<ElectronAPI['git']['listWorktrees']>(),
}
const homeBranchName = { get: vi.fn<ElectronAPI['homeBranchName']['get']>() }

/** What main holds for agent-1: `wanted` follows every setFolders, as main's does. */
function mainHolds(cwd: string): { wanted: string[] } {
  const held = { wanted: [] as string[] }
  const folders = (): AgentFolders => ({
    cwd,
    additionalDirectories: held.wanted,
    wanted: held.wanted,
    changing: false,
    takesFolders: true,
  })
  agents.foldersGet.mockImplementation(async () => ({ data: folders() }))
  agents.setFolders.mockImplementation(async (input) => {
    held.wanted = input.additionalDirectories
    return { data: true }
  })
  return held
}

const lastList = (): string[] | undefined =>
  agents.setFolders.mock.calls.at(-1)?.[0].additionalDirectories

const problemOf = () => useSessionFoldersStore.getState().sessions.get('agent-1')?.problem

const tab = (cwd: string) =>
  terminalSessionOf({
    id: 'agent-1',
    projectId: SCRATCH_PROJECT_ID,
    tabTitle: 'Rate limits',
    cwd,
  })

const addLane = vi.fn()
const create = vi.fn()

/** As main answers it: the worktree's card joins its repo's cards. */
function worktreesJoinTheirRepo(): void {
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
}

function seedRenderer(): void {
  useWorkspaceStore.setState({
    ...useWorkspaceStore.getInitialState(),
    workspaces: [api, web, docs],
    projectsByWorkspaceId: new Map([
      ['ws-api', [mainCard('ws-api'), apiTreeCard]],
      ['ws-web', [mainCard('ws-web')]],
      ['ws-docs', [mainCard('ws-docs')]],
    ]),
  })
  useTaskStore.setState({ tasks: [], addLane, create })
  useSessionFoldersStore.setState(useSessionFoldersStore.getInitialState(), true)
  useSessionStore.setState({
    ...useSessionStore.getInitialState(),
    sessions: new Map([['agent-1', tab(API_TREE)]]),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  git.isRepo.mockImplementation(async (path) => ({ isRepo: true, root: path }))
  git.listBranches.mockResolvedValue({ branches: [] })
  git.listWorktrees.mockResolvedValue({ worktrees: [] })
  homeBranchName.get.mockResolvedValue({ text: 'feat/rate-limits' })
  addLane.mockResolvedValue(true)
  create.mockResolvedValue(true)
  vi.stubGlobal('window', { electronAPI: electronApiOf({ agents, git, homeBranchName }) })
  worktreesJoinTheirRepo()
  seedRenderer()
})

describe('addToSession — a current checkout', () => {
  it('adds the workspace folder to the wanted list and counts the add', async () => {
    mainHolds(API_TREE).wanted = ['/notes']
    await addToSession('agent-1', webRoot, 'checkout')
    expect(lastList()).toEqual(['/notes', '/repos/web'])
    expect(recordUse).toHaveBeenCalledWith('core.agent.add-folder', 'click', expect.anything())
    expect(recordUse.mock.calls[0][2].failed).toBeUndefined()
  })

  it('leaves the task alone', async () => {
    useTaskStore.setState({
      tasks: [task({ lanes: [{ repoRoot: '/repos/api', branch: 'feat/limits' }] })],
    })
    mainHolds(API_TREE)
    await addToSession('agent-1', webRoot, 'checkout')
    expect(addLane).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })
})

describe('addToSession — a plain folder', () => {
  it('adds the folder as it is', async () => {
    mainHolds(API_TREE)
    await addToSession('agent-1', { kind: 'folder', path: '/Users/me/notes' }, 'worktree')
    expect(lastList()).toEqual(['/Users/me/notes'])
    expect(create).not.toHaveBeenCalled()
  })
})

describe('addToSession — a new worktree', () => {
  it('uses the branch the session is on and joins the session task', async () => {
    mainHolds(API_TREE)
    const lane = { repoRoot: '/repos/api', branch: 'feat/limits' }
    useTaskStore.setState({ tasks: [task({ id: 't-1', lanes: [lane] })] })
    await addToSession('agent-1', webRoot, 'worktree')
    const card = useWorkspaceStore
      .getState()
      .projectsByWorkspaceId.get('ws-web')
      ?.find((p) => p.gitBranch === 'feat/limits')
    expect(card?.worktreePath).toBeDefined()
    expect(lastList()).toEqual([card?.worktreePath])
    expect(addLane).toHaveBeenCalledWith('t-1', { repoRoot: '/repos/web', branch: 'feat/limits' })
    expect(homeBranchName.get).not.toHaveBeenCalled()
  })

  it('does not add a lane the task already has', async () => {
    mainHolds(API_TREE)
    const lanes = [
      { repoRoot: '/repos/api', branch: 'feat/limits' },
      { repoRoot: '/repos/web', branch: 'feat/limits' },
    ]
    useTaskStore.setState({ tasks: [task({ id: 't-1', lanes })] })
    await addToSession('agent-1', webRoot, 'worktree')
    expect(addLane).not.toHaveBeenCalled()
  })
})

describe('addToSession — a new worktree and the task', () => {
  it('makes a task with both lanes when the session is on a branch and has none', async () => {
    mainHolds(API_TREE)
    await addToSession('agent-1', webRoot, 'worktree')
    expect(create).toHaveBeenCalledWith({
      title: 'Rate limits',
      lanes: [
        { repoRoot: '/repos/api', branch: 'feat/limits' },
        { repoRoot: '/repos/web', branch: 'feat/limits' },
      ],
    })
  })

  it('names the branch from the tab title when the session is in a checkout, with no task', async () => {
    mainHolds('/repos/api')
    useSessionStore.setState({ sessions: new Map([['agent-1', tab('/repos/api')]]) })
    await addToSession('agent-1', webRoot, 'worktree')
    expect(homeBranchName.get).toHaveBeenCalledWith({ prompt: 'Rate limits' })
    expect(createFromDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({ selectedBranch: 'feat/rate-limits' }),
      })
    )
    expect(create).not.toHaveBeenCalled()
    expect(addLane).not.toHaveBeenCalled()
  })
})

describe('addToSession — while the worktree is made', () => {
  it('shows the setup while the worktree is made, and clears it after', async () => {
    mainHolds(API_TREE)
    let during: unknown
    createFromDraft.mockImplementationOnce(async (request) => {
      during = useSessionFoldersStore.getState().sessions.get('agent-1')?.settingUp
      return `wt-${request.workspaceId}`
    })
    await addToSession('agent-1', webRoot, 'worktree')
    expect(during).toMatchObject({ branch: 'feat/limits', workspaceName: 'web' })
    expect(useSessionFoldersStore.getState().sessions.get('agent-1')?.settingUp).toBeUndefined()
  })
})

describe('addToSession — two quick adds', () => {
  it('ends with both folders in the list', async () => {
    mainHolds(API_TREE)
    await Promise.all([
      addToSession('agent-1', webRoot, 'checkout'),
      addToSession('agent-1', docsRoot, 'checkout'),
    ])
    expect(lastList()).toEqual(['/repos/web', '/repos/docs'])
  })
})

describe('addToSession — cancelled while it waits for the turn', () => {
  it('leaves the task alone and counts no add', async () => {
    mainHolds(API_TREE)
    agents.setFolders.mockImplementation(async () => ({ data: true }))
    await addToSession('agent-1', webRoot, 'worktree')
    expect(create).not.toHaveBeenCalled()
    expect(recordUse).not.toHaveBeenCalled()
    expect(problemOf()).toBeUndefined()
  })
})

describe('addToSession — when main refuses', () => {
  it('says the folder was not added and why, counts the failure, and keeps the task', async () => {
    mainHolds(API_TREE)
    agents.setFolders.mockResolvedValue({
      error: 'refused',
      message: 'Send a message first, then add folders.',
    })
    await addToSession('agent-1', webRoot, 'worktree')
    expect(problemOf()).toMatchObject({
      verb: 'added',
      name: 'web',
      reason: 'Send a message first, then add folders.',
    })
    expect(recordUse.mock.calls[0][2].failed).toBe(true)
    expect(create).not.toHaveBeenCalled()
    expect(addLane).not.toHaveBeenCalled()
  })
})

describe('addToSession — when the worktree cannot be made', () => {
  it('keeps the leftover folder that stopped the worktree, and sends nothing', async () => {
    mainHolds(API_TREE)
    createFromDraft.mockResolvedValue({ field: 'form', message: 'exists', reason: 'leftover' })
    await addToSession('agent-1', webRoot, 'worktree')
    expect(problemOf()?.leftover).toEqual({
      repoRoot: '/repos/web',
      worktreePath: '/repos/web/.worktrees/feat/limits',
      branch: 'feat/limits',
    })
    expect(agents.setFolders).not.toHaveBeenCalled()
    expect(recordUse.mock.calls[0][2].failed).toBe(true)
  })

  it('forgets the failure at the next attempt', async () => {
    mainHolds(API_TREE)
    agents.setFolders.mockResolvedValueOnce({ error: 'refused', message: 'No.' })
    await addToSession('agent-1', webRoot, 'checkout')
    await addToSession('agent-1', webRoot, 'checkout')
    expect(problemOf()).toBeUndefined()
  })
})

describe('removeFromSession', () => {
  it('shortens the list and touches no files, worktrees or task lanes', async () => {
    mainHolds(API_TREE).wanted = ['/repos/web', '/repos/docs']
    await removeFromSession('agent-1', ['/repos/web'])
    expect(lastList()).toEqual(['/repos/docs'])
    expect(createFromDraft).not.toHaveBeenCalled()
    expect(addLane).not.toHaveBeenCalled()
  })
})

describe('a closed session', () => {
  it('leaves no state behind', async () => {
    mainHolds(API_TREE)
    agents.setFolders.mockResolvedValue({ error: 'refused', message: 'No.' })
    await addToSession('agent-1', webRoot, 'checkout')
    expect(useSessionFoldersStore.getState().sessions.has('agent-1')).toBe(true)
    useSessionStore.setState({ sessions: new Map() })
    expect(useSessionFoldersStore.getState().sessions.has('agent-1')).toBe(false)
  })
})
