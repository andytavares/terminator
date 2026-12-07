import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ChatContextRow, ChatGreeting } from '../../../../src/components/agent/ChatContext'
import { useChatContextStore } from '../../../../src/stores/chat-context.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import { resetStore, workspaceFixture } from '../../../../../test-support/src/renderer-stores'

const openDirectory = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  installElectronApi({ dialog: { openDirectory } })
  resetStore(useChatContextStore, { chats: new Map() })
  resetStore(useWorkspaceStore, {
    workspaces: [workspaceFixture({ id: 'ws-api', name: 'api-gateway' })],
  })
})

function mountChat(sessionId = 'chat-1'): void {
  useChatContextStore.getState().open(sessionId)
  render(
    <>
      <ChatGreeting sessionId={sessionId} />
      <ChatContextRow sessionId={sessionId} problem={null} />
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
    expect(screen.getByRole('heading', { name: 'What do you want to work on today?' })).toBeTruthy()
    expect(
      screen.getByText(
        'Talk it through first. Attach a workspace when the agent should work in one.'
      )
    ).toBeTruthy()
    expect(screen.getByText('No folders · works on its own')).toBeTruthy()
  })

  it('shows none of it for a tab that is not a new chat', () => {
    render(
      <>
        <ChatGreeting sessionId="agent-1" />
        <ChatContextRow sessionId="agent-1" problem={null} />
      </>
    )
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByText('No folders · works on its own')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add workspace or folder' })).toBeNull()
  })
})

describe('ChatContext — attaching a workspace', () => {
  it('attaches a ticked workspace and shows its chip in place of No folders', async () => {
    mountChat()
    await openPicker()
    await userEvent.click(screen.getByRole('checkbox', { name: 'api-gateway' }))
    expect(chatOf()?.roots).toEqual([{ kind: 'workspace', workspaceId: 'ws-api' }])
    expect(screen.getByRole('button', { name: 'Remove api-gateway' })).toBeTruthy()
    expect(screen.queryByText('No folders · works on its own')).toBeNull()
  })

  it('detaches a workspace when its chip is removed', async () => {
    mountChat()
    useChatContextStore.getState().attach('chat-1', { kind: 'workspace', workspaceId: 'ws-api' })
    await userEvent.click(await screen.findByRole('button', { name: 'Remove api-gateway' }))
    expect(chatOf()?.roots).toEqual([])
    expect(screen.getByText('No folders · works on its own')).toBeTruthy()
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
