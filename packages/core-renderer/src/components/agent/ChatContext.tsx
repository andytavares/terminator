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
import type { Project, Workspace } from '../../../../core-shared/src/types/index'
import { rootName } from './folder-places'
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

/** A folder as a chip, with a button that takes it off the list. `pending` draws it dashed: the
 *  folder is asked for and not applied yet. A chip with no `onRemove` cannot be taken off. */
export function FolderChip(props: {
  name: string
  title?: string
  icon: React.ReactNode
  pending?: boolean
  onRemove?: () => void
}) {
  const { name, title, icon, pending, onRemove } = props
  return (
    <li title={title} className={pending ? 'chat-context__pending' : undefined}>
      <Chip icon={icon}>
        {name}
        {onRemove && <IconButton icon={X} size="sm" label={`Remove ${name}`} onClick={onRemove} />}
      </Chip>
    </li>
  )
}

function RootChip({ sessionId, root }: { sessionId: string; root: ChatRoot }) {
  const name = rootName(
    root,
    useWorkspaceStore((s) => s.workspaces)
  )
  const Icon = root.kind === 'folder' ? Folder : FolderGit2
  return (
    <FolderChip
      name={name}
      title={root.kind === 'folder' ? root.path : undefined}
      icon={<Icon aria-hidden />}
      onRemove={() => useChatContextStore.getState().detach(sessionId, root)}
    />
  )
}

/** What the picker needs to know, whoever the workspaces are added to. */
export interface Picker {
  isTicked: (workspace: Workspace) => boolean
  /** The workspace a running session started in: ticked, and it cannot be unticked. */
  startedId?: string
  onTick: (workspace: Workspace, on: boolean) => void
  onChooseFolder: () => void
  mode: ChatMode
  onMode: (mode: ChatMode) => void
  modeNote: string | null
}

function WorkspaceChoice({ workspace, picker }: { workspace: Workspace; picker: Picker }) {
  const started = picker.startedId === workspace.id
  const ticked = started || picker.isTicked(workspace)
  const setTicked = (on: boolean): void => picker.onTick(workspace, on)
  return (
    <li className="chat-picker__choice">
      <Checkbox
        checked={ticked}
        label={workspace.name}
        onChange={started ? undefined : setTicked}
      />
      {/* The checkbox carries the name and the keyboard; the words are a larger click target. */}
      <span aria-hidden="true" onClick={started ? undefined : () => setTicked(!ticked)}>
        {workspace.name}
      </span>
      {started && <small className="chat-picker__note">Started here</small>}
    </li>
  )
}

/** Asks for a folder, and hands over its path; nothing happens when the dialog is cancelled. */
async function chooseFolder(onPicked: (path: string) => void): Promise<void> {
  const picked = await window.electronAPI.dialog.openDirectory()
  if (!('cancelled' in picked)) onPicked(picked.filePath)
}

const attachFolder = (sessionId: string) => (path: string) =>
  useChatContextStore.getState().attach(sessionId, { kind: 'folder', path })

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
        onClick={() => void chooseFolder(attachFolder(sessionId))}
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

/** Whether added workspaces run on a new branch in a worktree each, or in their own checkout. */
function ModeChoice({ picker }: { picker: Picker }) {
  return (
    <>
      <SegmentedControl<ChatMode>
        label="Where attached repos run"
        options={MODES}
        value={picker.mode}
        onChange={picker.onMode}
        size="sm"
      />
      {picker.mode === 'worktree' && picker.modeNote && (
        <p className="chat-picker__note">{picker.modeNote}</p>
      )}
    </>
  )
}

function ContextPicker({ picker }: { picker: Picker }) {
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  return (
    <div className="chat-picker">
      <p className="chat-picker__heading">Workspaces</p>
      <ul className="chat-picker__list">
        {workspaces.map((workspace) => (
          <WorkspaceChoice key={workspace.id} {...{ workspace, picker }} />
        ))}
      </ul>
      <Button variant="ghost" size="sm" icon={FolderPlus} onClick={picker.onChooseFolder}>
        Choose a folder…
      </Button>
      <ModeChoice picker={picker} />
    </div>
  )
}

/** The Add workspace or folder button, and the picker it opens. */
export function AddContext({ picker }: { picker: Picker }) {
  const [open, setOpen] = useState(false)
  return (
    <li className="chat-context__add">
      <Button variant="ghost" size="sm" icon={Plus} onClick={() => setOpen(!open)}>
        {ADD_LABEL}
      </Button>
      {open && (
        <Popover label={ADD_LABEL} onDismiss={() => setOpen(false)}>
          <ContextPicker picker={picker} />
        </Popover>
      )}
    </li>
  )
}

/** The setup in progress, said plainly, with a way to stop it. */
export function SettingUpStatus({ settingUp }: { settingUp: SettingUp }) {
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

/** Removes the leftover folder, then `onRemoved` goes on. The error to show when it could not be
 *  removed, else null. */
function useRemoveLeftover(onRemoved: () => void) {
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
    onRemoved()
  }
  return { removeError, remove }
}

/** Why a folder change did not start, with Remove folder when a leftover folder is the cause;
 *  `onRemoved` asks again. */
export function ChatProblem(props: {
  problem: string
  leftover?: LeftoverWorktree
  onRemoved: () => void
}) {
  const { problem, leftover, onRemoved } = props
  const { removeError, remove } = useRemoveLeftover(onRemoved)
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

/** The chat's attached roots as chips, or No folder while it has none. */
function RootChips({ sessionId, roots }: { sessionId: string; roots: ChatRoot[] }) {
  if (roots.length > 0) {
    return roots.map((root) => (
      <RootChip key={JSON.stringify(root)} sessionId={sessionId} root={root} />
    ))
  }
  return (
    <li className="chat-context__alone">
      <Chip icon={<MessageSquare aria-hidden />}>No folder</Chip>
    </li>
  )
}

/** The picker of a new chat: it attaches to the chat's entry, which its first message reads. */
function useChatPicker(sessionId: string, chat: ChatContext): Picker {
  const { attach, detach, setMode } = useChatContextStore.getState()
  return {
    isTicked: (workspace) =>
      chat.roots.some((r) => r.kind === 'workspace' && r.workspaceId === workspace.id),
    onTick: (workspace, on) => {
      const root: ChatRoot = { kind: 'workspace', workspaceId: workspace.id }
      if (on) attach(sessionId, root)
      else detach(sessionId, root)
    },
    onChooseFolder: () => void chooseFolder(attachFolder(sessionId)),
    mode: chat.mode,
    onMode: (mode) => setMode(sessionId, mode),
    modeNote: 'Each repo gets .worktrees/<branch> on one branch, named from your first message.',
  }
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
  const picker = useChatPicker(sessionId, chat ?? { roots: [], mode: 'worktree' })
  if (chat === undefined) return null
  const onRemoved = (): void => {
    useChatContextStore.getState().setLeftover(sessionId, undefined)
    onRetry()
  }
  return (
    <div className="chat-context">
      <ul className="chat-context__roots" aria-label="Where the agent works">
        <li className="chat-context__label">Works in</li>
        <RootChips sessionId={sessionId} roots={chat.roots} />
        <AddContext picker={picker} />
      </ul>
      {chat.settingUp && <SettingUpStatus settingUp={chat.settingUp} />}
      {problem && <ChatProblem {...{ problem, onRemoved }} leftover={chat.leftover} />}
    </div>
  )
}
