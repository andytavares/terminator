import { create, type StoreApi } from 'zustand'

// What a new chat will work in once it sends its first message, keyed by the chat tab's session
// id. A chat has an entry only until then: the first message moves it into these folders.

export type ChatRoot = { kind: 'workspace'; workspaceId: string } | { kind: 'folder'; path: string }

/** 'worktree': each workspace gets a branch of its own. 'checkout': the repo's own folder. */
export type ChatMode = 'worktree' | 'checkout'

export interface ChatContext {
  roots: ChatRoot[]
  mode: ChatMode
}

interface ChatContextState {
  chats: Map<string, ChatContext>
  open: (sessionId: string) => void
  attach: (sessionId: string, root: ChatRoot) => void
  detach: (sessionId: string, root: ChatRoot) => void
  setMode: (sessionId: string, mode: ChatMode) => void
  forget: (sessionId: string) => void
}

type Change = (chat: ChatContext) => ChatContext
type SetState = StoreApi<ChatContextState>['setState']

const sameRoot = (a: ChatRoot, b: ChatRoot): boolean =>
  a.kind === 'workspace'
    ? b.kind === 'workspace' && a.workspaceId === b.workspaceId
    : b.kind === 'folder' && a.path === b.path

/** Applies `change` to the open chat `sessionId`; a session that is not one is left alone. */
function changeChat(set: SetState, sessionId: string, change: Change): void {
  set((state) => {
    const chat = state.chats.get(sessionId)
    if (chat === undefined) return {}
    return { chats: new Map(state.chats).set(sessionId, change(chat)) }
  })
}

const withRoot =
  (root: ChatRoot): Change =>
  (chat) =>
    chat.roots.some((r) => sameRoot(r, root)) ? chat : { ...chat, roots: [...chat.roots, root] }

const withoutRoot =
  (root: ChatRoot): Change =>
  (chat) => ({ ...chat, roots: chat.roots.filter((r) => !sameRoot(r, root)) })

function forgetChat(set: SetState, sessionId: string): void {
  set((state) => {
    const chats = new Map(state.chats)
    chats.delete(sessionId)
    return { chats }
  })
}

export const useChatContextStore = create<ChatContextState>((set) => ({
  chats: new Map(),
  open: (sessionId) =>
    set((state) => ({
      chats: new Map(state.chats).set(sessionId, { roots: [], mode: 'worktree' }),
    })),
  attach: (sessionId, root) => changeChat(set, sessionId, withRoot(root)),
  detach: (sessionId, root) => changeChat(set, sessionId, withoutRoot(root)),
  setMode: (sessionId, mode) => changeChat(set, sessionId, (chat) => ({ ...chat, mode })),
  forget: (sessionId) => forgetChat(set, sessionId),
}))
