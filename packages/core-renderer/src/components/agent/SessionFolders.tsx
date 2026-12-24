import React, { useMemo, useState } from 'react'
import { Folder, FolderGit2 } from 'lucide-react'
import type { AgentFolders } from '../../../../core-shared/src/schemas/agents.schema'
import { useChatContextStore, type ChatMode } from '../../stores/chat-context.store'
import { useSessionFoldersStore } from '../../stores/session-folders.store'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { useHomeDir } from '../../hooks/useHomeDir'
import { addToSession, removeFromSession } from '../../terminal/session-folders'
import { AddContext, ChatProblem, FolderChip, SettingUpStatus, type Picker } from './ChatContext'
import { folderName, folderOwner, isChatFolder, type FolderPlaces } from './folder-places'
import { useAgentFolders } from './use-agent-transcript'
import './ChatContext.css'

function usePlaces(): FolderPlaces {
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const projectsByWorkspace = useWorkspaceStore((s) => s.projectsByWorkspaceId)
  const homeDir = useHomeDir()
  const projects = useMemo(() => [...projectsByWorkspace.values()].flat(), [projectsByWorkspace])
  return { workspaces, projects, homeDir }
}

/** Where the picker adds to a running session. A worktree starts as what the session uses. */
function useSessionPicker(sessionId: string, folders: AgentFolders, places: FolderPlaces): Picker {
  const own = folderOwner(folders.cwd, places)
  const branch = own.project?.isWorktree ? own.project.gitBranch : undefined
  const [picked, setMode] = useState<ChatMode>()
  const mode = picked ?? (branch === undefined ? 'checkout' : 'worktree')
  const asked = (workspace: { id: string }): string[] =>
    folders.wanted.filter((folder) => folderOwner(folder, places).workspace?.id === workspace.id)
  return {
    isTicked: (workspace) => asked(workspace).length > 0,
    startedId: own.workspace?.id,
    onTick: (workspace, on) =>
      void (on
        ? addToSession(sessionId, { kind: 'workspace', workspaceId: workspace.id }, mode)
        : removeFromSession(sessionId, asked(workspace))),
    onChooseFolder: () =>
      void window.electronAPI.dialog.openDirectory().then((chosen) => {
        if (!('cancelled' in chosen))
          void addToSession(sessionId, { kind: 'folder', path: chosen.filePath }, mode)
      }),
    mode,
    onMode: setMode,
    modeNote:
      branch === undefined
        ? 'Gets a worktree on a new branch, named from this chat.'
        : `Gets a worktree on ${branch}, the branch of this session.`,
  }
}

type FolderState = 'active' | 'adding' | 'removing'

/** The folders beside the starting one: the ones now, then those asked for and not applied yet. */
function addedFolders({ additionalDirectories, wanted }: AgentFolders) {
  const now = additionalDirectories.map((folder) => ({
    folder,
    state: (wanted.includes(folder) ? 'active' : 'removing') as FolderState,
  }))
  const coming = wanted
    .filter((folder) => !additionalDirectories.includes(folder))
    .map((folder) => ({ folder, state: 'adding' as FolderState }))
  return [...now, ...coming]
}

function SessionChip(props: {
  sessionId: string
  folder: string
  places: FolderPlaces
  state?: FolderState
}) {
  const { sessionId, folder, places, state } = props
  const Icon = folderOwner(folder, places).workspace === undefined ? Folder : FolderGit2
  return (
    <FolderChip
      name={folderName(folder, places)}
      title={folder}
      icon={<Icon aria-hidden />}
      pending={state === 'adding'}
      onRemove={
        state === undefined || state === 'removing'
          ? undefined
          : () => void removeFromSession(sessionId, [folder])
      }
    />
  )
}

/** What the agent waits for: a status while it reloads, else which changes wait for the turn. */
function ChangeNote({ folders, places }: { folders: AgentFolders; places: FolderPlaces }) {
  const changes = addedFolders(folders).filter((c) => c.state !== 'active')
  const named = (state: FolderState): string[] =>
    changes.filter((c) => c.state === state).map((c) => folderName(c.folder, places))
  const [adding, removing] = [named('adding'), named('removing')]
  if (folders.changing) {
    const words =
      adding.length > 0 ? `Adding ${adding.join(', ')}` : `Removing ${removing.join(', ')}`
    return (
      <div role="status" className="chat-context__status">
        {words}…
      </div>
    )
  }
  const waiting = [
    adding.length > 0 && 'Adds when this turn ends',
    removing.length > 0 && 'Removes when this turn ends',
  ].filter(Boolean)
  return waiting.length === 0 ? null : <p className="chat-context__note">{waiting.join(' · ')}</p>
}

function FolderProblemRow(props: {
  sessionId: string
  folders: AgentFolders
  places: FolderPlaces
}) {
  const { sessionId, folders, places } = props
  const problem = useSessionFoldersStore((s) => s.sessions.get(sessionId)?.problem)
  if (problem === undefined) return null
  const { name, verb, reason, leftover, retry } = problem
  const where = folderName(folders.cwd, places)
  const text = `${name} could not be ${verb}. The agent still works in ${where}. ${reason}`
  const onRemoved = (): void => {
    useSessionFoldersStore.getState().change(sessionId, { problem: undefined })
    if (retry !== undefined) void addToSession(sessionId, retry.root, retry.mode)
  }
  return <ChatProblem problem={text} leftover={leftover} onRemoved={onRemoved} />
}

function LoadedRow({ sessionId, folders }: { sessionId: string; folders: AgentFolders }) {
  const places = usePlaces()
  const picker = useSessionPicker(sessionId, folders, places)
  const settingUp = useSessionFoldersStore((s) => s.sessions.get(sessionId)?.settingUp)
  // A chat's own empty folder says "No folder", which is wrong beside a real one.
  const showsStart = !isChatFolder(folders.cwd) || folders.additionalDirectories.length === 0
  return (
    <div className="chat-context">
      <ul className="chat-context__roots" aria-label="Where the agent works">
        <li className="chat-context__label">Works in</li>
        {showsStart && <SessionChip sessionId={sessionId} folder={folders.cwd} places={places} />}
        {addedFolders(folders).map(({ folder, state }) => (
          <SessionChip key={folder} {...{ sessionId, folder, places, state }} />
        ))}
        {folders.takesFolders ? (
          <AddContext picker={picker} />
        ) : (
          <li className="chat-context__alone">This agent works in one folder</li>
        )}
      </ul>
      <ChangeNote folders={folders} places={places} />
      {settingUp && <SettingUpStatus settingUp={settingUp} />}
      <FolderProblemRow {...{ sessionId, folders, places }} />
    </div>
  )
}

function SessionFoldersRow({ sessionId }: { sessionId: string }) {
  const folders = useAgentFolders(sessionId)
  return folders === null ? null : <LoadedRow sessionId={sessionId} folders={folders} />
}

/** Where a running agent works, and the picker that adds folders. A new chat that has not sent
 *  its first message has its own row, ChatContextRow. */
export function SessionFolders({ sessionId }: { sessionId: string }) {
  const isNewChat = useChatContextStore((s) => s.chats.has(sessionId))
  return isNewChat ? null : <SessionFoldersRow sessionId={sessionId} />
}
