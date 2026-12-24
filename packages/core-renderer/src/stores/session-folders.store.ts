import { create } from 'zustand'
import type { ChatMode, ChatRoot, LeftoverWorktree, SettingUp } from './chat-context.store'

// What a running agent tab shows about a change of its folders that main does not hold: the
// worktree being made, and why the last change did not go through. A tab has an entry from its
// first change until it closes.

/** What was asked for, so Remove folder can ask again. */
export interface AddRequest {
  root: ChatRoot
  mode: ChatMode
}

export interface FolderProblem {
  /** The folder or workspace the change was about, in plain words. */
  name: string
  verb: 'added' | 'removed'
  /** Why, in the words of whoever refused. */
  reason: string
  /** The folder that stopped a new worktree; Remove folder clears it. */
  leftover?: LeftoverWorktree
  /** Present for an add; the retry of a leftover. */
  retry?: AddRequest
}

interface SessionFolderWork {
  settingUp?: SettingUp
  problem?: FolderProblem
}

interface SessionFoldersState {
  sessions: Map<string, SessionFolderWork>
  change: (sessionId: string, patch: Partial<SessionFolderWork>) => void
  forget: (sessionId: string) => void
}

export const useSessionFoldersStore = create<SessionFoldersState>((set) => ({
  sessions: new Map(),
  change: (sessionId, patch) =>
    set((state) => ({
      sessions: new Map(state.sessions).set(sessionId, {
        ...state.sessions.get(sessionId),
        ...patch,
      }),
    })),
  forget: (sessionId) =>
    set((state) => {
      const sessions = new Map(state.sessions)
      sessions.delete(sessionId)
      return { sessions }
    }),
}))
