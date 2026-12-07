import { create, type StoreApi } from 'zustand'

// What a new chat will work in once it sends its first message, keyed by the chat tab's session
// id. A chat has an entry only until then: the first message moves it into these folders.

export type ChatRoot = { kind: 'workspace'; workspaceId: string } | { kind: 'folder'; path: string }

/** 'worktree': each workspace gets a branch of its own. 'checkout': the repo's own folder. */
export type ChatMode = 'worktree' | 'checkout'

/** The worktree a chat is waiting on. */
export interface SettingUp {
  branch: string
  workspaceName: string
  worktreePath: string
}

/** A folder an earlier setup left, which the next one trips on. */
export interface LeftoverWorktree {
  repoRoot: string
  worktreePath: string
  branch: string
}

export interface ChatContext {
  roots: ChatRoot[]
  mode: ChatMode
  /** Named on the first try, and kept so a retry uses the worktrees that try made. */
  branch?: string
  /** True while the first message is starting the chat over in its folders. */
  sending?: boolean
  /** Set while a workspace's worktree is being made, so the chat can show it and offer Cancel. */
  settingUp?: SettingUp
  /** The folder that stopped the last send; Remove clears it. */
  leftover?: LeftoverWorktree
}

interface ChatContextState {
  chats: Map<string, ChatContext>
  open: (sessionId: string) => void
  attach: (sessionId: string, root: ChatRoot) => void
  detach: (sessionId: string, root: ChatRoot) => void
  setMode: (sessionId: string, mode: ChatMode) => void
  setBranch: (sessionId: string, branch: string) => void
  setSending: (sessionId: string, sending: boolean) => void
  setSettingUp: (sessionId: string, settingUp: SettingUp | undefined) => void
  setLeftover: (sessionId: string, leftover: LeftoverWorktree | undefined) => void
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
  setBranch: (sessionId, branch) => changeChat(set, sessionId, (chat) => ({ ...chat, branch })),
  setSending: (sessionId, sending) => changeChat(set, sessionId, (chat) => ({ ...chat, sending })),
  setSettingUp: (sessionId, settingUp) =>
    changeChat(set, sessionId, (chat) => ({ ...chat, settingUp })),
  setLeftover: (sessionId, leftover) =>
    changeChat(set, sessionId, (chat) => ({ ...chat, leftover })),
  forget: (sessionId) => forgetChat(set, sessionId),
}))
