import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { SessionFolders } from '../../../../src/components/agent/SessionFolders'
import { useSessionFoldersStore } from '../../../../src/stores/session-folders.store'
import { useChatContextStore } from '../../../../src/stores/chat-context.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { useSessionStore } from '../../../../src/stores/session.store'
import { installElectronApi, pushedEvent } from '../../../../../test-support/src/electron-api'
import {
  projectFixture,
  resetStore,
  terminalSessionOf,
  workspaceFixture,
} from '../../../../../test-support/src/renderer-stores'
import { SCRATCH_PROJECT_ID } from '../../../../../core-shared/src/types/index'
import type { AgentFolders } from '../../../../../core-shared/src/schemas/agents.schema'

const API_TREE = '/repos/api/.worktrees/feat/limits'
const foldersGet = vi.fn()
const setFolders = vi.fn()
const openDirectory = vi.fn()
const removeLeftoverWorktree = vi.fn()
const cancelWorktree = vi.fn()
const pushes = pushedEvent<[{ sessionId: string; folders: AgentFolders }]>()

const foldersOf = (patch: Partial<AgentFolders> = {}): AgentFolders => ({
  cwd: API_TREE,
  additionalDirectories: [],
  wanted: [],
  changing: false,
  takesFolders: true,
  ...patch,
})

function seedWorkspaces(): void {
  const apiCards = [
    projectFixture({ id: 'main-api', workspaceId: 'ws-api', gitBranch: 'main' }),
    projectFixture({
      id: 'wt-api',
      workspaceId: 'ws-api',
      gitBranch: 'feat/limits',
      isWorktree: true,
      worktreePath: API_TREE,
    }),
  ]
  resetStore(useWorkspaceStore, {
    workspaces: [
      workspaceFixture({ id: 'ws-api', name: 'api', folderPath: '/repos/api' }),
      workspaceFixture({ id: 'ws-web', name: 'web', folderPath: '/repos/web' }),
    ],
    projectsByWorkspaceId: new Map([
      ['ws-api', apiCards],
      ['ws-web', [projectFixture({ id: 'main-web', workspaceId: 'ws-web', gitBranch: 'main' })]],
    ]),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  foldersGet.mockResolvedValue({ data: foldersOf() })
  setFolders.mockResolvedValue({ data: true })
  installElectronApi({
    agents: { foldersGet, setFolders, onFoldersChanged: pushes.addListener },
    app: { getInfo: async () => ({ homeDir: '/Users/me' }) } as never,
    dialog: { openDirectory },
    git: { removeLeftoverWorktree, cancelWorktree },
    usage: { recordUse: async () => ({ data: true }) },
  })
  resetStore(useChatContextStore, { chats: new Map() })
  resetStore(useSessionFoldersStore)
  const tab = terminalSessionOf({
    id: 'agent-1',
    projectId: SCRATCH_PROJECT_ID,
    tabTitle: 'Rate limits',
  })
  resetStore(useSessionStore, { sessions: new Map([['agent-1', tab]]) })
  seedWorkspaces()
})

async function mount(): Promise<void> {
  render(<SessionFolders sessionId="agent-1" />)
  await act(async () => {})
}

const row = () => screen.getByRole('list', { name: 'Where the agent works' })
const chips = () => within(row()).getAllByRole('listitem')

describe('SessionFolders — what shows', () => {
  it('shows nothing until main answers, and nothing when it has no answer', async () => {
    foldersGet.mockReturnValue(new Promise(() => {}))
    await mount()
    expect(screen.queryByText('Works in')).toBeNull()
  })

  it('shows nothing for an agent main does not know', async () => {
    foldersGet.mockResolvedValue({ data: null })
    await mount()
    expect(screen.queryByText('Works in')).toBeNull()
  })

  it('leaves a new chat to its own row, and does not ask main', async () => {
    useChatContextStore.getState().open('agent-1')
    await mount()
    expect(screen.queryByText('Works in')).toBeNull()
    expect(foldersGet).not.toHaveBeenCalled()
  })

  it('names the starting folder with its branch and gives it no remove button', async () => {
    await mount()
    const start = screen.getByTitle(API_TREE)
    expect(start.textContent).toBe('api on feat/limits')
    expect(within(start).queryByRole('button')).toBeNull()
  })
})

describe('SessionFolders — its folders', () => {
  it('names each added folder, a plain one by its last segment, each with Remove', async () => {
    foldersGet.mockResolvedValue({
      data: foldersOf({
        additionalDirectories: ['/repos/web', '/Users/me/notes'],
        wanted: ['/repos/web', '/Users/me/notes'],
      }),
    })
    await mount()
    expect(chips().map((li) => li.textContent)).toEqual(
      expect.arrayContaining(['web on main', 'notes'])
    )
    expect(screen.getByRole('button', { name: 'Remove web on main' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove notes' })).toBeTruthy()
  })
})

describe('SessionFolders — folders with no name of their own', () => {
  it('says Home folder for the home folder and No folder for a chat folder', async () => {
    foldersGet.mockResolvedValue({
      data: foldersOf({ cwd: '/Users/me', additionalDirectories: ['/tmp/terminator-chats/c1'] }),
    })
    await mount()
    expect(screen.getByText('Home folder')).toBeTruthy()
    expect(screen.getByText('No folder')).toBeTruthy()
  })

  it('stops saying No folder for the starting folder once another folder is added', async () => {
    foldersGet.mockResolvedValue({
      data: foldersOf({ cwd: '/tmp/terminator-chats/c1', additionalDirectories: ['/work/notes'] }),
    })
    await mount()
    expect(chips().map((li) => li.textContent)).toEqual([
      'Works in',
      'notes',
      'Add workspace or folder',
    ])
  })
})

describe('SessionFolders — what main pushes', () => {
  it('shows what main pushes, and a push beats a first answer that comes late', async () => {
    let answer: (reply: unknown) => void = () => {}
    foldersGet.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await mount()
    act(() =>
      pushes.deliver({
        sessionId: 'agent-1',
        folders: foldersOf({ additionalDirectories: ['/repos/web'], wanted: ['/repos/web'] }),
      })
    )
    await act(async () => answer({ data: foldersOf() }))
    expect(screen.getByText('web on main')).toBeTruthy()
  })
})

describe('SessionFolders — an agent of one folder', () => {
  it('says one folder for an agent that takes one, with no add button', async () => {
    foldersGet.mockResolvedValue({ data: foldersOf({ takesFolders: false }) })
    await mount()
    expect(screen.getByText('This agent works in one folder')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Add workspace or folder' })).toBeNull()
  })
})

describe('SessionFolders — changes that wait for the turn', () => {
  const waiting = foldersOf({ wanted: ['/repos/web'] })

  it('marks a folder asked for as waiting, and its Remove cancels it', async () => {
    foldersGet.mockResolvedValue({ data: waiting })
    await mount()
    expect(screen.getByText('Adds when this turn ends')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Remove web on main' }))
    expect(setFolders).toHaveBeenCalledWith({ sessionId: 'agent-1', additionalDirectories: [] })
  })

  it('says a removal waits, and offers no second Remove', async () => {
    foldersGet.mockResolvedValue({
      data: foldersOf({ additionalDirectories: ['/repos/web'], wanted: [] }),
    })
    await mount()
    expect(screen.getByText('Removes when this turn ends')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Remove web on main' })).toBeNull()
  })

  it('says what is being added while the agent reloads', async () => {
    foldersGet.mockResolvedValue({ data: { ...waiting, changing: true } })
    await mount()
    expect(screen.getByRole('status').textContent).toBe('Adding web on main…')
    expect(screen.queryByText('Adds when this turn ends')).toBeNull()
  })
})

describe('SessionFolders — the picker', () => {
  const open = () =>
    userEvent.click(screen.getByRole('button', { name: 'Add workspace or folder' }))

  it('ticks the starting workspace as started here, and starts on New worktree on a branch', async () => {
    await mount()
    await open()
    const picker = screen.getByRole('group', { name: 'Add workspace or folder' })
    expect(within(picker).getByRole('checkbox', { name: 'api' }).getAttribute('aria-checked')).toBe(
      'true'
    )
    expect(within(picker).getByText('Started here')).toBeTruthy()
    expect(
      within(picker).getByRole('radio', { name: 'New worktree' }).getAttribute('aria-checked')
    ).toBe('true')
  })

  it('starts on Current checkout when the session is not on a worktree branch', async () => {
    foldersGet.mockResolvedValue({ data: foldersOf({ cwd: '/repos/api' }) })
    await mount()
    await open()
    expect(
      screen.getByRole('radio', { name: 'Current checkout' }).getAttribute('aria-checked')
    ).toBe('true')
  })
})

describe('SessionFolders — what loads late', () => {
  it('starts on New worktree when the branch cards load after the row shows', async () => {
    resetStore(useWorkspaceStore, { workspaces: [], projectsByWorkspaceId: new Map() })
    await mount()
    act(seedWorkspaces)
    await userEvent.click(screen.getByRole('button', { name: 'Add workspace or folder' }))
    expect(screen.getByRole('radio', { name: 'New worktree' }).getAttribute('aria-checked')).toBe(
      'true'
    )
  })

  it('ignores an answer for the session it showed before', async () => {
    let answerFirst: (reply: unknown) => void = () => {}
    foldersGet.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
    const { rerender } = render(<SessionFolders sessionId="agent-1" />)
    rerender(<SessionFolders sessionId="agent-2" />)
    expect(await screen.findByText('api on feat/limits')).toBeTruthy()
    await act(async () => answerFirst({ data: foldersOf({ cwd: '/repos/web' }) }))
    expect(screen.getByText('api on feat/limits')).toBeTruthy()
  })
})

describe('SessionFolders — ticking in the picker', () => {
  const open = () =>
    userEvent.click(screen.getByRole('button', { name: 'Add workspace or folder' }))

  it('adds a workspace when ticked, and removes it when unticked', async () => {
    foldersGet.mockResolvedValue({ data: foldersOf({ cwd: '/repos/api' }) })
    await mount()
    await open()
    await userEvent.click(screen.getByRole('checkbox', { name: 'web' }))
    expect(setFolders).toHaveBeenLastCalledWith({
      sessionId: 'agent-1',
      additionalDirectories: ['/repos/web'],
    })
    act(() =>
      pushes.deliver({
        sessionId: 'agent-1',
        folders: foldersOf({
          cwd: '/repos/api',
          additionalDirectories: ['/repos/web'],
          wanted: ['/repos/web'],
        }),
      })
    )
    await userEvent.click(screen.getByRole('checkbox', { name: 'web' }))
    expect(setFolders).toHaveBeenLastCalledWith({ sessionId: 'agent-1', additionalDirectories: [] })
  })
})

describe('SessionFolders — choosing a folder', () => {
  const open = () =>
    userEvent.click(screen.getByRole('button', { name: 'Add workspace or folder' }))

  it('adds the folder that Choose a folder picks', async () => {
    openDirectory.mockResolvedValue({ filePath: '/Users/me/notes' })
    await mount()
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Choose a folder…' }))
    expect(setFolders).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      additionalDirectories: ['/Users/me/notes'],
    })
  })
})

describe('SessionFolders — setting up and failing', () => {
  it('shows the worktree being made, and Cancel stops it', async () => {
    cancelWorktree.mockResolvedValue({ cancelled: true })
    await mount()
    act(() =>
      useSessionFoldersStore.getState().change('agent-1', {
        settingUp: {
          branch: 'feat/limits',
          workspaceName: 'web',
          worktreePath: '/repos/web/.worktrees/feat/limits',
        },
      })
    )
    expect(screen.getByRole('status').textContent).toContain('Setting up feat/limits in web…')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(cancelWorktree).toHaveBeenCalledWith('/repos/web/.worktrees/feat/limits')
  })
})

const leftover = {
  repoRoot: '/repos/web',
  worktreePath: '/repos/web/.worktrees/feat/limits',
  branch: 'feat/limits',
}
const retry = {
  root: { kind: 'folder' as const, path: '/Users/me/notes' },
  mode: 'checkout' as const,
}

describe('SessionFolders — failing', () => {
  it('says the folder could not be added, where the agent still works, and why', async () => {
    await mount()
    act(() =>
      useSessionFoldersStore.getState().change('agent-1', {
        problem: {
          name: 'web',
          verb: 'added',
          reason: 'Send a message first, then add folders.',
        },
      })
    )
    expect(screen.getByRole('alert').textContent).toBe(
      'web could not be added. The agent still works in api on feat/limits. Send a message first, then add folders.'
    )
  })
})

describe('SessionFolders — a leftover folder', () => {
  it('removes a leftover folder and adds again', async () => {
    removeLeftoverWorktree.mockResolvedValue({ removed: true })
    await mount()
    act(() =>
      useSessionFoldersStore.getState().change('agent-1', {
        problem: { name: 'web', verb: 'added', reason: 'Remove it.', leftover, retry },
      })
    )
    await userEvent.click(screen.getByRole('button', { name: 'Remove folder' }))
    expect(removeLeftoverWorktree).toHaveBeenCalledWith(
      '/repos/web',
      leftover.worktreePath,
      'feat/limits'
    )
    expect(setFolders).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      additionalDirectories: ['/Users/me/notes'],
    })
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
