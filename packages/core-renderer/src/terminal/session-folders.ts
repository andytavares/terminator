import { useWorkspaceStore } from '../stores/workspace.store'
import { useSessionStore } from '../stores/session.store'
import { useTaskStore } from '../stores/task.store'
import {
  useSessionFoldersStore,
  type AddRequest,
  type FolderProblem,
} from '../stores/session-folders.store'
import type { ChatRoot } from '../stores/chat-context.store'
import { recordUse } from '../usage/record'
import { askBranchName, LeftoverWorktreeError } from '../components/home/start-work'
import { branchProblem, forgetWhenClosed, placeRoot } from './chat'
import {
  folderName,
  folderOwner,
  rootName,
  type FolderPlaces,
} from '../components/agent/folder-places'
import { promptBranch } from '../../../core-shared/src/home/branch-name'
import { TASK_TITLE_MAX_LENGTH } from '../../../core-shared/src/task-title'
import { sameLane } from '../../../core-shared/src/task-lanes'
import type { AgentFolders } from '../../../core-shared/src/schemas/agents.schema'

// Adding and removing folders of a running agent. Main holds the list and applies a change when
// the turn ends; here a workspace is placed (a worktree is made at once) and the list is sent.

type Reply = Awaited<ReturnType<Window['electronAPI']['agents']['setFolders']>>
type Subject = Pick<FolderProblem, 'name' | 'verb' | 'retry'>

/** What a placed add leaves for the rest: the branch it got and the session's own folder. */
interface Sent {
  branch: string | null
  folder: string
  cwd: string
  reply: Promise<Reply>
}

const NOT_RUNNING = 'The agent is not running.'
const DECLARE = { label: 'Add folder', kind: 'control', source: 'core' } as const

const queues = new Map<string, Promise<unknown>>()
const watched = new Set<string>()

const placesNow = (): FolderPlaces => {
  const { workspaces, projectsByWorkspaceId } = useWorkspaceStore.getState()
  return { workspaces, projects: [...projectsByWorkspaceId.values()].flat() }
}

const tabTitle = (sessionId: string): string =>
  useSessionStore.getState().sessions.get(sessionId)?.tabTitle ?? ''

/** Runs one change at a time per session, in the order asked. */
function inOrder<T>(sessionId: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(sessionId) ?? Promise.resolve()).then(job)
  queues.set(
    sessionId,
    run.catch(() => undefined)
  )
  return run
}

function watchClosing(sessionId: string): void {
  if (watched.has(sessionId)) return
  watched.add(sessionId)
  forgetWhenClosed(sessionId, () => {
    watched.delete(sessionId)
    queues.delete(sessionId)
    useSessionFoldersStore.getState().forget(sessionId)
  })
}

async function readFolders(sessionId: string): Promise<AgentFolders | null> {
  const answer = await window.electronAPI.agents.foldersGet({ sessionId })
  return 'data' in answer ? answer.data : null
}

/** Sends the list `change` makes of what main wants now. The answer comes once main applied it,
 *  which waits for the turn, so it is handed back rather than awaited: the next change may go. */
async function sendWanted(
  sessionId: string,
  change: (wanted: string[]) => string[]
): Promise<{ reply: Promise<Reply> } | null> {
  const latest = await readFolders(sessionId)
  if (latest === null) return null
  const additionalDirectories = change(latest.wanted)
  return { reply: window.electronAPI.agents.setFolders({ sessionId, additionalDirectories }) }
}

/** The branch a new worktree gets: the session's own, else one named from the tab's title. */
async function worktreeBranch(sessionId: string, cwd: string): Promise<string> {
  const own = folderOwner(cwd, placesNow()).project
  if (own?.isWorktree === true && own.gitBranch) return own.gitBranch
  const title = tabTitle(sessionId)
  return (await askBranchName(title)) ?? promptBranch(title)
}

/** The branch a new worktree gets for the request; null when it asks for none. */
function newBranchFor(sessionId: string, cwd: string, request: AddRequest) {
  const worktree = request.mode === 'worktree' && request.root.kind === 'workspace'
  return worktree ? worktreeBranch(sessionId, cwd) : Promise.resolve(null)
}

const subjectOf = (request: AddRequest): Subject => ({
  name: rootName(request.root, placesNow().workspaces),
  verb: 'added',
  retry: request,
})

/** The workspace in `request`, when it is one still open and its branch can be made. */
async function clashOf(request: AddRequest, branch: string | null): Promise<string | null> {
  const { root } = request
  const workspace = placesNow().workspaces.find(
    (w) => root.kind === 'workspace' && w.id === root.workspaceId
  )
  return branch === null || workspace === undefined ? null : branchProblem([workspace], branch)
}

const withFolder = (wanted: string[], folder: string): string[] =>
  wanted.includes(folder) ? wanted : [...wanted, folder]

/** Places the root, then sends the list with its folder; a problem when either cannot be done. */
async function placeAndSend(sessionId: string, request: AddRequest): Promise<Sent | FolderProblem> {
  const subject = subjectOf(request)
  const start = await readFolders(sessionId)
  if (start === null) return { ...subject, reason: NOT_RUNNING }
  const branch = await newBranchFor(sessionId, start.cwd, request)
  const clash = await clashOf(request, branch)
  if (clash !== null) return { ...subject, reason: clash }
  const placed = await placeRoot(request.root, branch, (settingUp) =>
    useSessionFoldersStore.getState().change(sessionId, { settingUp })
  )
  if (placed instanceof Error) {
    const leftover = placed instanceof LeftoverWorktreeError ? placed.leftover : undefined
    return { ...subject, reason: placed.message, leftover }
  }
  const sent = await sendWanted(sessionId, (wanted) => withFolder(wanted, placed.folder))
  if (sent === null) return { ...subject, reason: NOT_RUNNING }
  return { branch, folder: placed.folder, cwd: start.cwd, reply: sent.reply }
}

/** Why main refused the change; undefined when it applied it. */
async function refusedBy(
  reply: Promise<Reply>,
  subject: Subject
): Promise<FolderProblem | undefined> {
  const answer = await reply
  return 'data' in answer ? undefined : { ...subject, reason: answer.message }
}

/** The lane of the session's own folder, when it works on a branch of a workspace. */
function ownLane(cwd: string) {
  const { workspace, project } = folderOwner(cwd, placesNow())
  if (workspace === undefined || !project?.gitBranch) return null
  return { lane: { repoRoot: workspace.folderPath, branch: project.gitBranch }, project }
}

/** A workspace added on a worktree branch joins the session's task, or the task made for both. */
async function joinTask(sessionId: string, root: ChatRoot, sent: Sent): Promise<void> {
  const own = ownLane(sent.cwd)
  const added = placesNow().workspaces.find(
    (w) => root.kind === 'workspace' && w.id === root.workspaceId
  )
  if (sent.branch === null || own === null || added === undefined) return
  const addedLane = { repoRoot: added.folderPath, branch: sent.branch }
  const { tasks, addLane, create } = useTaskStore.getState()
  const task = tasks.find(
    (t) => t.archivedAt === null && t.lanes.some((lane) => sameLane(lane, own.lane))
  )
  if (task === undefined) {
    if (own.project.isWorktree) {
      const title = tabTitle(sessionId).slice(0, TASK_TITLE_MAX_LENGTH)
      await create({ title, lanes: [own.lane, addedLane] })
    }
  } else if (!task.lanes.some((lane) => sameLane(lane, addedLane))) {
    await addLane(task.id, addedLane)
  }
}

function finish(sessionId: string, problem: FolderProblem | undefined): void {
  if (problem !== undefined) useSessionFoldersStore.getState().change(sessionId, { problem })
  recordUse('core.agent.add-folder', 'click', {
    ...(problem === undefined ? {} : { failed: true }),
    declare: DECLARE,
  })
}

/** Adds a workspace or folder to the session's list. A worktree is made at once; main applies
 *  the change when the turn ends. A failure is kept in the session's folder state. */
export async function addToSession(
  sessionId: string,
  root: ChatRoot,
  mode: AddRequest['mode']
): Promise<void> {
  watchClosing(sessionId)
  useSessionFoldersStore.getState().change(sessionId, { problem: undefined })
  const request = { root, mode }
  const attempt = await inOrder(sessionId, () => placeAndSend(sessionId, request))
  if ('reason' in attempt) return finish(sessionId, attempt)
  const refused = await refusedBy(attempt.reply, subjectOf(request))
  if (refused !== undefined) return finish(sessionId, refused)
  // Main also answers "applied" for an add that was taken back while it waited.
  const now = await readFolders(sessionId)
  if (!now?.additionalDirectories.includes(attempt.folder)) return
  await joinTask(sessionId, root, attempt)
  finish(sessionId, undefined)
}

/** Takes folders off the list. Nothing on disk, no worktree and no task lane is touched. */
export async function removeFromSession(sessionId: string, folders: string[]): Promise<void> {
  watchClosing(sessionId)
  useSessionFoldersStore.getState().change(sessionId, { problem: undefined })
  const name = folders.map((folder) => folderName(folder, placesNow())).join(', ')
  const subject: Subject = { name, verb: 'removed' }
  const sent = await inOrder(sessionId, () =>
    sendWanted(sessionId, (wanted) => wanted.filter((folder) => !folders.includes(folder)))
  )
  const problem =
    sent === null ? { ...subject, reason: NOT_RUNNING } : await refusedBy(sent.reply, subject)
  if (problem !== undefined) useSessionFoldersStore.getState().change(sessionId, { problem })
}
