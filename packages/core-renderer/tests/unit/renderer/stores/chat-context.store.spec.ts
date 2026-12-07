import { describe, it, expect, beforeEach } from 'vitest'
import { useChatContextStore, type ChatRoot } from '../../../../src/stores/chat-context.store'

const store = () => useChatContextStore.getState()
const chatOf = (sessionId: string) => store().chats.get(sessionId)

const api: ChatRoot = { kind: 'workspace', workspaceId: 'ws-api' }
const web: ChatRoot = { kind: 'workspace', workspaceId: 'ws-web' }
const notes: ChatRoot = { kind: 'folder', path: '/Users/me/notes' }

beforeEach(() => {
  useChatContextStore.setState({ chats: new Map() })
})

describe('chat context — opening and forgetting', () => {
  it('opens a chat with no folders, in worktree mode', () => {
    store().open('chat-1')
    expect(chatOf('chat-1')).toEqual({ roots: [], mode: 'worktree' })
  })

  it('forgets a chat once it has sent its first message', () => {
    store().open('chat-1')
    store().forget('chat-1')
    expect(chatOf('chat-1')).toBeUndefined()
  })
})

describe('chat context — attaching folders', () => {
  it('keeps workspaces and folders in the order they were attached', () => {
    store().open('chat-1')
    store().attach('chat-1', web)
    store().attach('chat-1', notes)
    expect(chatOf('chat-1')?.roots).toEqual([web, notes])
  })

  it('attaches the same workspace or folder only once', () => {
    store().open('chat-1')
    store().attach('chat-1', api)
    store().attach('chat-1', { kind: 'workspace', workspaceId: 'ws-api' })
    store().attach('chat-1', notes)
    store().attach('chat-1', { kind: 'folder', path: '/Users/me/notes' })
    expect(chatOf('chat-1')?.roots).toEqual([api, notes])
  })

  it('detaches only the root asked for', () => {
    store().open('chat-1')
    store().attach('chat-1', api)
    store().attach('chat-1', web)
    store().detach('chat-1', { kind: 'workspace', workspaceId: 'ws-api' })
    expect(chatOf('chat-1')?.roots).toEqual([web])
  })

  it('leaves a session that is not an open chat alone', () => {
    store().attach('agent-1', api)
    expect(chatOf('agent-1')).toBeUndefined()
  })
})

describe('chat context — mode', () => {
  it('switches a chat to the repos’ own checkouts and keeps its folders', () => {
    store().open('chat-1')
    store().attach('chat-1', api)
    store().setMode('chat-1', 'checkout')
    expect(chatOf('chat-1')).toEqual({ roots: [api], mode: 'checkout' })
  })
})
