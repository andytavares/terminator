import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import {
  ChatContextRow,
  ChatFolders,
  ChatGreeting,
} from '../../../../src/components/agent/ChatContext'
import { emptyTranscript } from '../../../../src/components/agent/fold-updates'
import { useSessionRecordsStore } from '../../../../src/stores/session-records.store'
import { useChatContextStore } from '../../../../src/stores/chat-context.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import {
  projectFixture,
  resetStore,
  sessionRecordOf,
  workspaceFixture,
} from '../../../../../test-support/src/renderer-stores'

const openDirectory = vi.fn()
const cancelWorktree = vi.fn()
const removeLeftoverWorktree = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  installElectronApi({
    dialog: { openDirectory },
    git: { cancelWorktree, removeLeftoverWorktree },
  })
  resetStore(useChatContextStore, { chats: new Map() })
  resetStore(useWorkspaceStore, {
    workspaces: [workspaceFixture({ id: 'ws-api', name: 'api-gateway' })],
  })
})

function mountChat(sessionId = 'chat-1'): void {
  useChatContextStore.getState().open(sessionId)
  render(
    <>
      <ChatGreeting sessionId={sessionId} transcript={emptyTranscript} onPick={vi.fn()} />
      <ChatContextRow sessionId={sessionId} problem={null} onRetry={vi.fn()} />
    </>
  )
}

const chatOf = (sessionId = 'chat-1') => useChatContextStore.getState().chats.get(sessionId)

async function openPicker(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: 'Add workspace or folder' }))
}

describe('ChatContext — a new chat', () => {
  it('greets and says it works on its own while nothing is attached', () => {
    mountChat()
    expect(screen.getByRole('heading', { name: 'What do you want to work on?' })).toBeTruthy()
    expect(
      screen.getByText(
        'Pick where the agent works, or just talk it through. You can add a folder later.'
      )
    ).toBeTruthy()
    expect(screen.getByText('Works in')).toBeTruthy()
    expect(screen.getByText('No folder')).toBeTruthy()
  })

  it('shows none of it for a tab that is not a new chat', () => {
    render(
      <>
        <ChatGreeting sessionId="agent-1" transcript={emptyTranscript} onPick={vi.fn()} />
        <ChatContextRow sessionId="agent-1" problem={null} onRetry={vi.fn()} />
      </>
    )
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByText('No folder')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add workspace or folder' })).toBeNull()
  })
})

/** The Other folder… card's text: its name, then its line. */
const OTHER_FOLDER = 'Other folder…Any folder on this Mac'

const startingPoints = () =>
  within(screen.getByRole('group', { name: 'Start in' }))
    .getAllByRole('button')
    .map((button) => button.textContent)

describe('ChatGreeting — a chat with no folder', () => {
  beforeEach(() => {
    resetStore(useWorkspaceStore, {
      workspaces: [
        workspaceFixture({ id: 'ws-api', name: 'api-gateway' }),
        workspaceFixture({ id: 'ws-web', name: 'web-console' }),
        workspaceFixture({ id: 'ws-term', name: 'terminator' }),
        workspaceFixture({ id: 'ws-docs', name: 'docs' }),
      ],
    })
  })

  it('offers the first three workspaces and Other folder…', () => {
    mountChat()
    expect(startingPoints()).toEqual(['api-gateway', 'web-console', 'terminator', OTHER_FOLDER])
  })

  it('attaches a workspace when its chip is clicked', async () => {
    mountChat()
    await userEvent.click(screen.getByRole('button', { name: 'web-console' }))
    expect(chatOf()?.roots).toEqual([{ kind: 'workspace', workspaceId: 'ws-web' }])
  })

  it('attaches the folder picked from Other folder…', async () => {
    openDirectory.mockResolvedValue({ filePath: '/Users/me/notes/specs' })
    mountChat()
    await userEvent.click(screen.getByRole('button', { name: /^Other folder…/ }))
    expect(chatOf()?.roots).toEqual([{ kind: 'folder', path: '/Users/me/notes/specs' }])
  })
})

describe('ChatGreeting — a workspace card', () => {
  afterEach(() => resetStore(useWorkspaceStore))

  it("shows the checkout's branch and how many worktrees the workspace has", () => {
    resetStore(useWorkspaceStore, {
      workspaces: [workspaceFixture({ id: 'ws-api', name: 'api-gateway' })],
      projectsByWorkspaceId: new Map([
        [
          'ws-api',
          [
            projectFixture({ id: 'p-main', workspaceId: 'ws-api', gitBranch: 'main' }),
            projectFixture({ id: 'p-a', workspaceId: 'ws-api', isWorktree: true }),
            projectFixture({ id: 'p-b', workspaceId: 'ws-api', isWorktree: true }),
          ],
        ],
      ]),
    })
    mountChat()
    expect(startingPoints()).toEqual([
      'api-gatewaymain · 2 worktrees',
      'Other folder…Any folder on this Mac',
    ])
  })
})

describe('ChatGreeting — a chat in a workspace', () => {
  beforeEach(() => {
    resetStore(useWorkspaceStore, {
      workspaces: [workspaceFixture({ id: 'ws-api', name: 'api-gateway' })],
      projectsByWorkspaceId: new Map([
        [
          'ws-api',
          [projectFixture({ id: 'p-api', workspaceId: 'ws-api', gitBranch: 'rate-limit' })],
        ],
      ]),
    })
  })

  it('says the workspace and branch it works in, and offers no chips', () => {
    mountChat()
    act(() =>
      useChatContextStore.getState().attach('chat-1', { kind: 'workspace', workspaceId: 'ws-api' })
    )
    expect(screen.getByRole('heading', { name: 'What do you want to work on?' })).toBeTruthy()
    expect(
      screen.getByText(
        'This chat works in api-gateway on rate-limit. Its checks and preview can run in an environment.'
      )
    ).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Start in' })).toBeNull()
  })
})

describe('ChatGreeting — a chat in a plain folder', () => {
  it('names a plain folder by its last segment, with no branch', () => {
    mountChat()
    act(() =>
      useChatContextStore.getState().attach('chat-1', { kind: 'folder', path: '/Users/me/specs' })
    )
    expect(
      screen.getByText(
        'This chat works in specs. Its checks and preview can run in an environment.'
      )
    ).toBeTruthy()
  })
})

describe('ChatContext — attaching a workspace', () => {
  it('attaches a ticked workspace and shows its chip in place of No folder', async () => {
    mountChat()
    await openPicker()
    await userEvent.click(screen.getByRole('checkbox', { name: 'api-gateway' }))
    expect(chatOf()?.roots).toEqual([{ kind: 'workspace', workspaceId: 'ws-api' }])
    expect(screen.getByRole('button', { name: 'Remove api-gateway' })).toBeTruthy()
    expect(screen.queryByText('No folder')).toBeNull()
  })

  it('detaches a workspace when its chip is removed', async () => {
    mountChat()
    useChatContextStore.getState().attach('chat-1', { kind: 'workspace', workspaceId: 'ws-api' })
    await userEvent.click(await screen.findByRole('button', { name: 'Remove api-gateway' }))
    expect(chatOf()?.roots).toEqual([])
    expect(screen.getByText('No folder')).toBeTruthy()
  })
})

describe('ChatContext — choosing a folder', () => {
  it('attaches the picked folder and names it by its last segment, the full path as its title', async () => {
    openDirectory.mockResolvedValue({ filePath: '/Users/me/notes/specs' })
    mountChat()
    await openPicker()
    await userEvent.click(screen.getByRole('button', { name: 'Choose a folder…' }))
    expect(chatOf()?.roots).toEqual([{ kind: 'folder', path: '/Users/me/notes/specs' }])
    expect(screen.getByTitle('/Users/me/notes/specs').textContent).toContain('specs')
  })

  it('attaches nothing when the folder dialog is cancelled', async () => {
    openDirectory.mockResolvedValue({ cancelled: true })
    mountChat()
    await openPicker()
    await userEvent.click(screen.getByRole('button', { name: 'Choose a folder…' }))
    expect(chatOf()?.roots).toEqual([])
  })
})

const WORKTREE_LINE =
  'Each repo gets .worktrees/<branch> on one branch, named from your first message.'

describe('ChatContext — where attached repos run', () => {
  it('starts on New worktree and says what that makes', async () => {
    mountChat()
    await openPicker()
    expect(screen.getByRole('radio', { name: 'New worktree' }).getAttribute('aria-checked')).toBe(
      'true'
    )
    expect(screen.getByText(WORKTREE_LINE)).toBeTruthy()
  })

  it('switches to Current checkout and drops the worktree line', async () => {
    mountChat()
    await openPicker()
    await userEvent.click(screen.getByRole('radio', { name: 'Current checkout' }))
    expect(chatOf()?.mode).toBe('checkout')
    expect(screen.queryByText(WORKTREE_LINE)).toBeNull()
  })
})

const API_TREE = '/code/api/.worktrees/feat/limits'
const WEB_TREE = '/code/web/.worktrees/feat/limits'

function recordWorkingIn(cwd: string, additionalDirectories?: string[]): void {
  const snapshot = {
    sessionId: 'agent-2',
    projectId: 'wt-api',
    workspaceName: 'api-gateway',
    projectName: null,
    branch: 'feat/limits',
    tabTitle: 'Chat',
    shell: null,
    startedAt: '2026-12-07T00:00:00Z',
  }
  const agent = {
    agentId: 'claude',
    transport: 'acp' as const,
    sessionId: 'agent-2',
    transcriptPath: null,
    cwd,
    branch: null,
    capturedAt: '2026-12-07T00:00:00Z',
    ...(additionalDirectories ? { additionalDirectories } : {}),
  }
  const records = new Map([['agent-2', sessionRecordOf(snapshot, { agent })]])
  resetStore(useSessionRecordsStore, { records })
}

const worktreeCard = (workspaceId: string, worktreePath: string) =>
  projectFixture({ id: `wt-${workspaceId}`, workspaceId, gitBranch: 'feat/limits', worktreePath })

describe('ChatFolders — a chat working in several repos', () => {
  beforeEach(() => {
    resetStore(useWorkspaceStore, {
      workspaces: [
        workspaceFixture({ id: 'ws-api', name: 'api-gateway', folderPath: '/code/api' }),
        workspaceFixture({ id: 'ws-web', name: 'web-console', folderPath: '/code/web' }),
      ],
      projectsByWorkspaceId: new Map([
        ['ws-api', [worktreeCard('ws-api', API_TREE)]],
        ['ws-web', [worktreeCard('ws-web', WEB_TREE)]],
      ]),
    })
  })

  it('names each repo and its branch, with the folder as the title', () => {
    recordWorkingIn(API_TREE, [WEB_TREE, '/Users/me/notes'])
    render(<ChatFolders sessionId="agent-2" />)
    const strip = screen.getByRole('group', { name: 'Working in' })
    const names = within(strip)
      .getAllByRole('listitem')
      .map((item) => [item.textContent, item.title])
    expect(names).toEqual([
      ['api-gateway · feat/limits', API_TREE],
      ['web-console · feat/limits', WEB_TREE],
      ['notes', '/Users/me/notes'],
    ])
  })
})

describe('ChatFolders — a chat in one folder', () => {
  it('shows nothing for a session that works in one folder', () => {
    recordWorkingIn(API_TREE)
    render(<ChatFolders sessionId="agent-2" />)
    expect(screen.queryByRole('group', { name: 'Working in' })).toBeNull()
  })
})

describe('ChatContext — while a worktree is set up', () => {
  const settingUp = {
    branch: 'feat/limits',
    workspaceName: 'api-gateway',
    worktreePath: '/repos/api/.worktrees/feat/limits',
  }

  it('says what is being set up and stops it with Cancel', async () => {
    cancelWorktree.mockResolvedValue({ cancelled: true })
    mountChat()
    act(() => useChatContextStore.getState().setSettingUp('chat-1', settingUp))
    expect(screen.getByRole('status').textContent).toBe(
      'Setting up feat/limits in api-gateway… Large workspaces can take a minute.Cancel'
    )
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(cancelWorktree).toHaveBeenCalledWith('/repos/api/.worktrees/feat/limits')
  })

  it('shows no status when nothing is being set up', () => {
    mountChat()
    expect(screen.queryByRole('status')).toBeNull()
  })
})

const leftover = {
  repoRoot: '/repos/api',
  worktreePath: '/repos/api/.worktrees/feat/limits',
  branch: 'feat/limits',
}

function mountRefused(onRetry = vi.fn()): typeof onRetry {
  useChatContextStore.getState().open('chat-1')
  useChatContextStore.getState().setLeftover('chat-1', leftover)
  render(
    <ChatContextRow sessionId="chat-1" problem="Remove it, then send again." onRetry={onRetry} />
  )
  return onRetry
}

describe('ChatContext — a leftover folder', () => {
  it('removes the folder, then sends the message again', async () => {
    removeLeftoverWorktree.mockResolvedValue({ success: true })
    const onRetry = mountRefused()
    await userEvent.click(screen.getByRole('button', { name: 'Remove folder' }))
    expect(removeLeftoverWorktree).toHaveBeenCalledWith(
      '/repos/api',
      '/repos/api/.worktrees/feat/limits',
      'feat/limits'
    )
    expect(onRetry).toHaveBeenCalledOnce()
    expect(chatOf()?.leftover).toBeUndefined()
  })

  it('offers no Remove folder when the chat has no leftover', () => {
    useChatContextStore.getState().open('chat-1')
    render(<ChatContextRow sessionId="chat-1" problem="Some other problem" onRetry={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Remove folder' })).toBeNull()
  })
})

describe('ChatContext — a leftover folder that cannot be removed', () => {
  it('says why and does not send', async () => {
    removeLeftoverWorktree.mockResolvedValue({ error: 'permission denied' })
    const onRetry = mountRefused()
    await userEvent.click(screen.getByRole('button', { name: 'Remove folder' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not remove .worktrees/feat/limits: permission denied'
    )
    expect(onRetry).not.toHaveBeenCalled()
  })
})

describe('ChatGreeting — a skill row', () => {
  const LONG = 'Build isometric figures that explain a technical idea. Works in React. (user)'

  function mountWithSkill(description: string): void {
    useChatContextStore.getState().open('chat-1')
    const transcript = {
      ...emptyTranscript,
      commands: [{ name: 'anatomy', description, hint: null }],
    }
    render(<ChatGreeting sessionId="chat-1" transcript={transcript} onPick={vi.fn()} />)
  }

  const skillRow = () =>
    within(screen.getByRole('list', { name: 'Start from a skill' })).getByRole('button')

  it('shows the description without the source tag the agent adds', () => {
    mountWithSkill(LONG)
    expect(skillRow().textContent).toBe(
      '/anatomyBuild isometric figures that explain a technical idea. Works in React.'
    )
  })

  it('keeps the whole description, tag included, as the row title', () => {
    mountWithSkill(LONG)
    expect(skillRow().title).toBe(LONG)
  })

  it('keeps a bracketed word that is not a source tag', () => {
    mountWithSkill('Draft release notes (beta)')
    expect(skillRow().textContent).toBe('/anatomyDraft release notes (beta)')
  })
})
