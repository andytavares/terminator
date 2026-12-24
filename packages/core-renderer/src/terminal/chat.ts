import type { AgentConfigOption, AgentStarted } from '@terminator/extension-sdk'
import {
  useChatContextStore,
  type ChatContext,
  type ChatRoot,
  type SettingUp,
} from '../stores/chat-context.store'
import { useWorkspaceStore } from '../stores/workspace.store'
import { useSessionStore } from '../stores/session.store'
import { useSettingsStore } from '../stores/settings.store'
import { useTaskStore } from '../stores/task.store'
import { useExtensionRegistry } from '../extensions/registry'
import { recordUse } from '../usage/record'
import { startAgentTab } from './agent-tab'
import { branchPlace } from './start-session'
import { revealSession } from './navigate-to-session'
import {
  LeftoverWorktreeError,
  askBranchName,
  mainProjectId,
  projectForBranch,
} from '../components/home/start-work'
import { checkRepos } from '../components/home/across-repos'
import { splitAttachedContext } from '../components/agent/attached-context'
import { promptBranch } from '../../../core-shared/src/home/branch-name'
import { quickName } from '../../../core-shared/src/session-names'
import { SCRATCH_PROJECT_ID, type Workspace } from '../../../core-shared/src/types/index'
import type { QueuedMessage } from '../../../core-shared/src/schemas/agents.schema'
import { sessionNamesApi } from '../shell/session-names-api'

// New chat: an agent tab that starts with no prompt. Folders attached before its first message
// are where that message runs, in a new tab; the empty chat tab then closes.

export type ChatImage = NonNullable<QueuedMessage['images']>[number]

/** Where one attached root runs: its folder and the project its tab belongs to. */
interface Placed {
  folder: string
  projectId: string
}

const TITLE = 'Chat'
const NOT_STARTED = 'The agent could not be started.'
const STILL_STARTING = 'Still starting this chat. Wait a moment.'
const TASK_TITLE_LENGTH = 80

/** Starts an empty chat in a folder of its own under Scratch and shows it; null when none started. */
export async function startChat(): Promise<string | null> {
  recordUse('core.chat.new', 'click', {
    declare: { label: 'New chat', kind: 'control', source: 'core' },
  })
  const folder = await window.electronAPI.agents.chatFolder()
  if (!('data' in folder)) return null
  const started = await startAgentTab({
    cwd: folder.data,
    projectId: SCRATCH_PROJECT_ID,
    title: TITLE,
  })
  if (started === null) return null
  useChatContextStore.getState().open(started.sessionId)
  forgetWhenClosed(started.sessionId, () =>
    useChatContextStore.getState().forget(started.sessionId)
  )
  useWorkspaceStore.getState().setScratchActive(true)
  useExtensionRegistry.getState().setActiveGlobalTab(null)
  revealSession(started.sessionId)
  return started.sessionId
}

/** Runs `forget` once the tab is closed, so it leaves no entry behind. A tab can join the session
 * list after its start answers, so only a session seen there and then gone counts as closed. */
export function forgetWhenClosed(sessionId: string, forget: () => void): void {
  let seen = useSessionStore.getState().sessions.has(sessionId)
  const stop = useSessionStore.subscribe(({ sessions }) => {
    if (sessions.has(sessionId)) seen = true
    else if (seen) {
      stop()
      forget()
    }
  })
}

/** What a chat or task is named once its first message is known: the first line of what was
 *  typed, without the context attached after it; still Chat when only context was sent. */
const firstLineTitle = (text: string): string =>
  splitAttachedContext(text).text.trim().split('\n')[0].slice(0, TASK_TITLE_LENGTH) || TITLE

/** Names the tab from what was typed: a short name at once, then the one main suggests, unless
 *  the operator renamed the tab meanwhile. Off in settings, the first line as before. */
function nameChat(sessionId: string, text: string): void {
  const sessions = useSessionStore.getState()
  if (useSettingsStore.getState().globalSettings?.ui?.nameSessionsFromPrompt === false) {
    sessions.renameSession(sessionId, firstLineTitle(text))
    return
  }
  const typed = splitAttachedContext(text).text
  sessions.nameAutomatically(sessionId, quickName(typed))
  if (typed.trim() === '') return
  void sessionNamesApi()
    .suggestName?.({ text: typed })
    .then((reply) => {
      if (!('data' in reply)) return
      const { title, url } = reply.data.source
      useSessionStore.getState().nameAutomatically(sessionId, reply.data.name, { title, url })
    })
}

function sendPrompt(sessionId: string, text: string, images?: ChatImage[]): void {
  void window.electronAPI.agents.prompt({ sessionId, text, images })
}

/** Sends a chat's first message, moving it into its attached folders when it has any. Null when
 * sent, else why not in plain words. */
export async function sendFirstMessage(
  sessionId: string,
  text: string,
  images?: ChatImage[]
): Promise<string | null> {
  const chat = useChatContextStore.getState().chats.get(sessionId)
  if (chat?.sending === true) return STILL_STARTING
  if (chat !== undefined && chat.roots.length > 0) {
    useChatContextStore.getState().setSending(sessionId, true)
    const problem = await moveChat(sessionId, chat, { text, images })
    useChatContextStore.getState().setSending(sessionId, false)
    return problem
  }
  sendPrompt(sessionId, text, images)
  nameChat(sessionId, text)
  useChatContextStore.getState().forget(sessionId)
  return null
}

const openWorkspace = (workspaceId: string): Workspace | undefined =>
  useWorkspaceStore.getState().workspaces.find((w) => w.id === workspaceId)

const attachedWorkspaces = (roots: ChatRoot[]): Workspace[] =>
  roots.flatMap((root) =>
    root.kind === 'workspace' ? (openWorkspace(root.workspaceId) ?? []) : []
  )

/** The one branch every workspace gets in worktree mode; null when no workspace needs one. */
async function chatBranch(sessionId: string, chat: ChatContext, text: string) {
  if (chat.mode !== 'worktree' || attachedWorkspaces(chat.roots).length === 0) return null
  if (chat.branch !== undefined) return chat.branch
  const branch = (await askBranchName(text)) ?? promptBranch(text)
  useChatContextStore.getState().setBranch(sessionId, branch)
  return branch
}

/** The first workspace that cannot take the branch, in plain words; null when all can. */
export async function branchProblem(
  workspaces: Workspace[],
  branch: string
): Promise<string | null> {
  const problems = await checkRepos(workspaces, branch)
  return problems.values().next().value ?? null
}

/** `projectId`'s folder: the branch's worktree, else the repo's folder. */
function placedIn(projectId: string | Error): Placed | Error {
  if (projectId instanceof Error) return projectId
  const place = branchPlace(projectId)
  return place === null ? new Error(NOT_STARTED) : { folder: place.cwd, projectId }
}

type SetSettingUp = (settingUp: SettingUp | undefined) => void

/** Where `root` runs: on `branch` in a worktree of its own, else in the repo's own checkout.
 *  `setSettingUp` is told of the worktree being made, and when it is done. */
export async function placeRoot(
  root: ChatRoot,
  branch: string | null,
  setSettingUp: SetSettingUp
): Promise<Placed | Error> {
  if (root.kind === 'folder') return { folder: root.path, projectId: SCRATCH_PROJECT_ID }
  const workspace = openWorkspace(root.workspaceId)
  if (workspace === undefined) return new Error('A workspace in this chat is no longer open.')
  if (branch === null) return placedIn(mainProjectId(workspace))
  try {
    const projectId = await projectForBranch(workspace, branch, (worktreePath) =>
      setSettingUp({ branch, workspaceName: workspace.name, worktreePath })
    )
    return placedIn(projectId)
  } finally {
    setSettingUp(undefined)
  }
}

/** Places each root in order, one after another (git takes a lock per repo); stops at a failure. */
async function placeRoots(
  roots: ChatRoot[],
  branch: string | null,
  setSettingUp: SetSettingUp
): Promise<Placed[] | Error> {
  const placed: Placed[] = []
  for (const root of roots) {
    const place = await placeRoot(root, branch, setSettingUp)
    if (place instanceof Error) return place
    placed.push(place)
  }
  return placed
}

/** An agent tab named `title` in the first folder, working in the others beside it. */
async function startInFolders(
  [first, ...rest]: Placed[],
  title: string
): Promise<AgentStarted | string> {
  let reason = NOT_STARTED
  const started = await startAgentTab({
    cwd: first.folder,
    ...(rest.length === 0 ? {} : { additionalDirectories: rest.map((p) => p.folder) }),
    projectId: first.projectId,
    title,
    onStartFailed: (why) => {
      reason = why
    },
  })
  return started ?? reason
}

/** One task holding a lane per workspace, as Start work → Across repos records it. */
async function recordTask(text: string, workspaces: Workspace[], branch: string): Promise<void> {
  const title = firstLineTitle(text)
  const lanes = workspaces.map((w) => ({ repoRoot: w.folderPath, branch }))
  await useTaskStore.getState().create({ title, lanes })
}

const CARRIED_PICKS = ['agent', 'model', 'effort']

/** Gives the new session the agent, model and effort picked in the empty chat; a refusal is ignored.
 * One pick at a time, against the new session's current options: an agent switch rebuilds them. */
async function carryPicks(fromSessionId: string, started: AgentStarted): Promise<void> {
  const before = await window.electronAPI.agents.configGet({ sessionId: fromSessionId })
  if (!('data' in before)) return
  let now = started.configOptions
  for (const id of CARRIED_PICKS) {
    const value = before.data.find((option) => option.id === id)?.currentValue
    if (value === undefined || !needsPick(now, id, value)) continue
    await window.electronAPI.agents.setConfig({ sessionId: started.sessionId, configId: id, value })
    const after = await window.electronAPI.agents.configGet({ sessionId: started.sessionId })
    if ('data' in after) now = after.data
  }
}

/** Whether the session offers `value` for `id` and holds another one now. */
function needsPick(options: AgentConfigOption[], id: string, value: string): boolean {
  const option = options.find((o) => o.id === id)
  return !!option && option.currentValue !== value && option.options.some((o) => o.value === value)
}

interface FirstMessage {
  text: string
  images?: ChatImage[]
}

/** Starts the chat over in its attached folders with the message, then closes the empty tab. */
async function moveChat(sessionId: string, chat: ChatContext, message: FirstMessage) {
  useChatContextStore.getState().setLeftover(sessionId, undefined)
  const workspaces = attachedWorkspaces(chat.roots)
  const branch = await chatBranch(sessionId, chat, message.text)
  const problem = branch === null ? null : await branchProblem(workspaces, branch)
  if (problem !== null) return problem
  const placed = await placeRoots(chat.roots, branch, (settingUp) =>
    useChatContextStore.getState().setSettingUp(sessionId, settingUp)
  )
  if (placed instanceof LeftoverWorktreeError) {
    useChatContextStore.getState().setLeftover(sessionId, placed.leftover)
  }
  if (placed instanceof Error) return placed.message
  const started = await startInFolders(placed, firstLineTitle(message.text))
  if (typeof started === 'string') return started
  await carryPicks(sessionId, started)
  sendPrompt(started.sessionId, message.text, message.images)
  revealSession(started.sessionId)
  if (branch !== null && workspaces.length > 1) await recordTask(message.text, workspaces, branch)
  await useSessionStore.getState().closeSession(sessionId)
  useChatContextStore.getState().forget(sessionId)
  return null
}
