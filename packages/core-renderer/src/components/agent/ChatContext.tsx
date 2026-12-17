import React, { useState } from 'react'
import { Folder, FolderGit2, FolderPlus, MessageSquare, Plus, X } from 'lucide-react'
import { plural } from '@terminator/extension-sdk/plain'
import {
  Button,
  Checkbox,
  Chip,
  IconButton,
  Popover,
  SegmentedControl,
} from '@terminator/extension-ui'
import {
  useChatContextStore,
  type ChatContext,
  type ChatMode,
  type ChatRoot,
  type LeftoverWorktree,
  type SettingUp,
} from '../../stores/chat-context.store'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { useSessionRecordsStore } from '../../stores/session-records.store'
import type { Project, Workspace } from '../../../../core-shared/src/types/index'
import { worktreeFolder } from '../home/start-work'
import type { AgentCommand, Transcript } from './fold-updates'
import './ChatContext.css'

const ADD_LABEL = 'Add workspace or folder'

const MODES = [
  { value: 'worktree', label: 'New worktree' },
  { value: 'checkout', label: 'Current checkout' },
] as const

const useChat = (sessionId: string): ChatContext | undefined =>
  useChatContextStore((s) => s.chats.get(sessionId))

const lastSegment = (path: string): string => path.split('/').filter(Boolean).pop() ?? path

function rootName(root: ChatRoot, workspaces: Workspace[]): string {
  if (root.kind === 'folder') return lastSegment(root.path)
  return workspaces.find((w) => w.id === root.workspaceId)?.name ?? root.workspaceId
}

function RootChip({ sessionId, root }: { sessionId: string; root: ChatRoot }) {
  const name = rootName(
    root,
    useWorkspaceStore((s) => s.workspaces)
  )
  const Icon = root.kind === 'folder' ? Folder : FolderGit2
  return (
    <li title={root.kind === 'folder' ? root.path : undefined}>
      <Chip icon={<Icon aria-hidden />}>
        {name}
        <IconButton
          icon={X}
          size="sm"
          label={`Remove ${name}`}
          onClick={() => useChatContextStore.getState().detach(sessionId, root)}
        />
      </Chip>
    </li>
  )
}

function WorkspaceChoice(props: { sessionId: string; workspace: Workspace; chat: ChatContext }) {
  const { sessionId, workspace, chat } = props
  const root: ChatRoot = { kind: 'workspace', workspaceId: workspace.id }
  const ticked = chat.roots.some((r) => r.kind === 'workspace' && r.workspaceId === workspace.id)
  const { attach, detach } = useChatContextStore.getState()
  const setTicked = (on: boolean): void => (on ? attach(sessionId, root) : detach(sessionId, root))
  return (
    <li className="chat-picker__choice">
      <Checkbox checked={ticked} label={workspace.name} onChange={setTicked} />
      {/* The checkbox carries the name and the keyboard; the words are a larger click target. */}
      <span aria-hidden="true" onClick={() => setTicked(!ticked)}>
        {workspace.name}
      </span>
    </li>
  )
}

async function chooseFolder(sessionId: string): Promise<void> {
  const picked = await window.electronAPI.dialog.openDirectory()
  if ('cancelled' in picked) return
  useChatContextStore.getState().attach(sessionId, { kind: 'folder', path: picked.filePath })
}

/** The branch the chat will work on: the one named for it, else the workspace's checkout. */
function rootBranch(root: ChatRoot, chat: ChatContext, projects: Map<string, Project[]>) {
  if (root.kind === 'folder') return undefined
  const checkout = projects.get(root.workspaceId)?.find((p) => !p.isWorktree)
  return chat.branch ?? checkout?.gitBranch
}

/** "This chat works in api-gateway on rate-limit." for the chat's first root. */
function WorksIn({ chat, root }: { chat: ChatContext; root: ChatRoot }) {
  const name = rootName(
    root,
    useWorkspaceStore((s) => s.workspaces)
  )
  const branch = rootBranch(
    root,
    chat,
    useWorkspaceStore((s) => s.projectsByWorkspaceId)
  )
  const where = branch === undefined ? name : `${name} on ${branch}`
  return (
    <p className="chat-greeting__line">
      This chat works in {where}. Its checks and preview can run in an environment.
    </p>
  )
}

/** "main · 2 worktrees": the checkout's branch and the worktree count; null with no projects. */
function checkoutLine(projects: Project[] = []): string | null {
  if (projects.length === 0) return null
  const branch = projects.find((p) => !p.isWorktree)?.gitBranch
  const worktrees = projects.filter((p) => p.isWorktree).length
  const count = `${worktrees} ${plural(worktrees, 'worktree')}`
  return branch ? `${branch} · ${count}` : count
}

/** A starting point as a card: its name, and a quiet line under it. */
function StartCard(props: { name: string; line: string | null; onClick: () => void }) {
  return (
    <button type="button" className="chat-greeting__card" onClick={props.onClick}>
      <span className="chat-greeting__card-name">{props.name}</span>
      {props.line && <small className="chat-greeting__card-line">{props.line}</small>}
    </button>
  )
}

/** One click attaches one of the first three workspaces, or a folder from the dialog. */
function StartingPoints({ sessionId }: { sessionId: string }) {
  const workspaces = useWorkspaceStore((s) => s.workspaces).slice(0, 3)
  const projects = useWorkspaceStore((s) => s.projectsByWorkspaceId)
  const attachWorkspace = (workspaceId: string): void =>
    useChatContextStore.getState().attach(sessionId, { kind: 'workspace', workspaceId })
  return (
    <div className="chat-greeting__starts" role="group" aria-label="Start in">
      {workspaces.map((workspace) => (
        <StartCard
          key={workspace.id}
          name={workspace.name}
          line={checkoutLine(projects.get(workspace.id))}
          onClick={() => attachWorkspace(workspace.id)}
        />
      ))}
      <StartCard
        name="Other folder…"
        line="Any folder on this Mac"
        onClick={() => void chooseFolder(sessionId)}
      />
    </div>
  )
}

/** The first skills the agent offers, as plain rows; a click puts the skill in the box. */
function SkillRows(props: { commands: AgentCommand[]; onPick: (text: string) => void }) {
  if (props.commands.length === 0) return null
  return (
    <div className="chat-greeting__skills">
      <p className="chat-greeting__skills-head">Start from a skill</p>
      <ul className="chat-greeting__skill-list" aria-label="Start from a skill">
        {props.commands.slice(0, SHOWN_SKILLS).map((command) => (
          <li key={command.name}>
            <button
              type="button"
              className="chat-greeting__skill"
              title={command.description}
              onClick={() => props.onPick(`/${command.name} `)}
            >
              <code>/{command.name}</code>
              <span>{command.description.replace(/\s*\((user|project)\)$/, '')}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

const SHOWN_SKILLS = 3

interface ChatGreetingProps {
  sessionId: string
  transcript: Transcript
  /** Puts a picked skill in the composer without sending it. */
  onPick: (text: string) => void
}

/** The question a new chat opens on, while its transcript is empty. */
export function ChatGreeting({ sessionId, transcript, onPick }: ChatGreetingProps) {
  const chat = useChat(sessionId)
  if (chat === undefined || transcript.entries.length > 0) return null
  const [root] = chat.roots
  return (
    <div className="chat-greeting">
      <h2 className="chat-greeting__title">What do you want to work on?</h2>
      {root === undefined ? (
        <>
          <p className="chat-greeting__line">
            Pick where the agent works, or just talk it through. You can add a folder later.
          </p>
          <StartingPoints sessionId={sessionId} />
        </>
      ) : (
        <WorksIn chat={chat} root={root} />
      )}
      <SkillRows commands={transcript.commands} onPick={onPick} />
    </div>
  )
}

/** Whether attached repos run on a new branch in a worktree each, or in their own checkout. */
function ModeChoice({ sessionId, mode }: { sessionId: string; mode: ChatMode }) {
  return (
    <>
      <SegmentedControl<ChatMode>
        label="Where attached repos run"
        options={MODES}
        value={mode}
        onChange={(next) => useChatContextStore.getState().setMode(sessionId, next)}
        size="sm"
      />
      {mode === 'worktree' && (
        <p className="chat-picker__note">
          Each repo gets .worktrees/&lt;branch&gt; on one branch, named from your first message.
        </p>
      )}
    </>
  )
}

function ContextPicker({ sessionId, chat }: { sessionId: string; chat: ChatContext }) {
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  return (
    <div className="chat-picker">
      <p className="chat-picker__heading">Workspaces</p>
      <ul className="chat-picker__list">
        {workspaces.map((workspace) => (
          <WorkspaceChoice key={workspace.id} {...{ sessionId, workspace, chat }} />
        ))}
      </ul>
      <Button
        variant="ghost"
        size="sm"
        icon={FolderPlus}
        onClick={() => void chooseFolder(sessionId)}
      >
        Choose a folder…
      </Button>
      <ModeChoice sessionId={sessionId} mode={chat.mode} />
    </div>
  )
}

function AddContext({ sessionId, chat }: { sessionId: string; chat: ChatContext }) {
  const [open, setOpen] = useState(false)
  return (
    <li className="chat-context__add">
      <Button variant="ghost" size="sm" icon={Plus} onClick={() => setOpen(!open)}>
        {ADD_LABEL}
      </Button>
      {open && (
        <Popover label={ADD_LABEL} onDismiss={() => setOpen(false)}>
          <ContextPicker sessionId={sessionId} chat={chat} />
        </Popover>
      )}
    </li>
  )
}

/** The setup in progress, said plainly, with a way to stop it. */
function SettingUpStatus({ settingUp }: { settingUp: SettingUp }) {
  const { branch, workspaceName, worktreePath } = settingUp
  return (
    <div role="status" className="chat-context__status">
      <span>
        Setting up {branch} in {workspaceName}… Large workspaces can take a minute.
      </span>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => void window.electronAPI.git.cancelWorktree(worktreePath)}
      >
        Cancel
      </Button>
    </div>
  )
}

/** Removes the leftover folder; on success the chat forgets it and `onRetry` sends again. The
 *  error to show when it could not be removed, else null. */
function useRemoveLeftover(sessionId: string, onRetry: () => void) {
  const [removeError, setRemoveError] = useState<string | null>(null)
  const remove = async ({ repoRoot, worktreePath, branch }: LeftoverWorktree): Promise<void> => {
    const removed = await window.electronAPI.git.removeLeftoverWorktree(
      repoRoot,
      worktreePath,
      branch
    )
    if ('error' in removed) {
      setRemoveError(`Could not remove ${worktreeFolder(branch)}: ${removed.error}`)
      return
    }
    setRemoveError(null)
    useChatContextStore.getState().setLeftover(sessionId, undefined)
    onRetry()
  }
  return { removeError, remove }
}

/** Why the first message did not start, with Remove folder when a leftover folder is the cause. */
function ChatProblem(props: {
  sessionId: string
  problem: string
  leftover?: LeftoverWorktree
  onRetry: () => void
}) {
  const { sessionId, problem, leftover, onRetry } = props
  const { removeError, remove } = useRemoveLeftover(sessionId, onRetry)
  return (
    <div className="chat-context__problem-row">
      <p role="alert" className="chat-context__problem">
        {removeError ?? problem}
      </p>
      {leftover && (
        <Button variant="ghost" size="sm" onClick={() => void remove(leftover)}>
          Remove folder
        </Button>
      )}
    </div>
  )
}

/** Where a new chat will work: its attached workspaces and folders, and the picker that adds them.
 *  `problem` is why its first message could not start, in plain words; `onRetry` sends it again. */
export function ChatContextRow(props: {
  sessionId: string
  problem: string | null
  onRetry: () => void
}) {
  const { sessionId, problem, onRetry } = props
  const chat = useChat(sessionId)
  if (chat === undefined) return null
  return (
    <div className="chat-context">
      <ul className="chat-context__roots" aria-label="Where the agent works">
        <li className="chat-context__label">Works in</li>
        {chat.roots.length === 0 ? (
          <li className="chat-context__alone">
            <Chip icon={<MessageSquare aria-hidden />}>No folder</Chip>
          </li>
        ) : (
          chat.roots.map((root) => (
            <RootChip key={JSON.stringify(root)} sessionId={sessionId} root={root} />
          ))
        )}
        <AddContext sessionId={sessionId} chat={chat} />
      </ul>
      {chat.settingUp && <SettingUpStatus settingUp={chat.settingUp} />}
      {problem && <ChatProblem {...{ sessionId, problem, onRetry }} leftover={chat.leftover} />}
    </div>
  )
}

/** "api-gateway · feat/limits" for a repo's checkout or worktree; a plain folder by its name. */
function folderName(folder: string, workspaces: Workspace[], projects: Project[]): string {
  const project = projects.find((p) => p.worktreePath === folder)
  const workspace = workspaces.find((w) => w.id === project?.workspaceId || w.folderPath === folder)
  if (workspace === undefined) return lastSegment(folder)
  return project?.gitBranch ? `${workspace.name} · ${project.gitBranch}` : workspace.name
}

/** Where a chat that started in several folders works: each repo with its branch. */
export function ChatFolders({ sessionId }: { sessionId: string }): React.JSX.Element | null {
  const agent = useSessionRecordsStore((s) => s.records.get(sessionId)?.agent ?? null)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const projectsByWorkspace = useWorkspaceStore((s) => s.projectsByWorkspaceId)
  const others = agent?.additionalDirectories ?? []
  if (agent === null || others.length === 0) return null
  const projects = [...projectsByWorkspace.values()].flat()
  return (
    <div className="chat-folders" role="group" aria-label="Working in">
      <span className="chat-folders__label">Working in</span>
      <ul className="chat-context__roots">
        {[agent.cwd, ...others].map((folder) => (
          <li key={folder} title={folder}>
            <Chip icon={<FolderGit2 aria-hidden />}>
              {folderName(folder, workspaces, projects)}
            </Chip>
          </li>
        ))}
      </ul>
    </div>
  )
}
