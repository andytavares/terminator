import { SEND_TO_AGENT_ACTION } from '@terminator/extension-sdk/plain'
import { useHomeFeedStore } from '../../stores/home-feed.store'
import { startAgentInBranch } from '../../terminal/start-session'
import { runFeedAction } from './desk-actions'
import { startWork } from './start-work'
import { useToastStore } from '../../stores/toast.store'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { planResume } from '../../sidebar/resume'
import type { ThreadLane } from './lane-details'
import { useTaskStore } from '../../stores/task.store'
import { useParkedThreads } from './parked-threads'
import { workKeyId, type WorkThread } from '../../home/work-threads'
import type { Project } from '../../../../core-shared/src/types/index'
import type { SessionFacts } from '../../sidebar/session-facts'
import { leadSessionOf } from '../../home/ask-threads'

export { leadSessionOf }

/** The stopped session to resume first: the most recent one `planResume` accepts. */
export function resumableSessionOf(sessions: readonly SessionFacts[]): SessionFacts | undefined {
  return sessions
    .filter((s) => planResume(s) !== null)
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt)[0]
}

/** Opens a plain terminal on the lane's branch, in the workspace of its repo; shows why when it cannot. */
export async function openNewTerminalOnLane(lane: ThreadLane): Promise<void> {
  const workspace = useWorkspaceStore
    .getState()
    .workspaces.find((w) => w.folderPath === lane.repoRoot)
  const message = workspace
    ? await startWork({ kind: 'branch', branch: lane.branch, workspace, runAs: 'terminal' })
    : 'The repository of this branch is not one of your workspaces.'
  if (message !== null) useToastStore.getState().addToast({ type: 'error', message })
}

/** Archives or restores a thread: a stored task through the task store, other work by hand. */
export function toggleArchived(thread: WorkThread): void {
  if (thread.taskId !== null) {
    void useTaskStore.getState().archive(thread.taskId, !thread.archived)
    return
  }
  const parked = useParkedThreads.getState()
  if (thread.archived) parked.unpark(thread.key)
  else parked.park(thread.key)
}

/** The worktree project on this lane's repo and branch, when the app made one. */
function worktreeProjectOf(lane: ThreadLane): Project | undefined {
  const { workspaces, projectsByWorkspaceId } = useWorkspaceStore.getState()
  const workspace = workspaces.find((w) => w.folderPath === lane.repoRoot)
  const projects = workspace ? (projectsByWorkspaceId.get(workspace.id) ?? []) : []
  return projects.find((p) => p.isWorktree && p.gitBranch === lane.branch)
}

/** True when deleting the task also removes a worktree the app made, and that worktree's branch. */
export function hasWorktree(thread: WorkThread): boolean {
  return thread.lanes.some((lane) => worktreeProjectOf(lane) !== undefined)
}

/** What was kept: `what` when `step` throws or answers `false`, otherwise null. */
async function keptIfFailed(what: string, step: () => Promise<boolean>): Promise<string | null> {
  try {
    return (await step()) ? null : what
  } catch {
    return what
  }
}

/** Removes the lane's worktree, then its branch; the worktree goes first because git keeps a branch
 *  that is checked out in one. A branch the app made no worktree for, such as main, stays. */
async function deleteLane(lane: ThreadLane): Promise<Array<string | null>> {
  const project = worktreeProjectOf(lane)
  if (!project) return []
  const worktree = await keptIfFailed(`the worktree of ${lane.branch}`, async () => {
    await useWorkspaceStore.getState().deleteProject(project.id)
    return true
  })
  const branch = await keptIfFailed(`the branch ${lane.branch}`, async () => {
    const result = await window.electronAPI.git.deleteBranch(lane.repoRoot, lane.branch)
    return !('error' in result)
  })
  return [worktree, branch]
}

/** Deletes a kept-aside thread for good: its worktrees and branches, its closed session records and
 *  its stored task. Never throws; one error toast names whatever could not be deleted. */
export async function deleteForGood(thread: WorkThread): Promise<void> {
  const kept: Array<string | null> = []
  for (const lane of thread.lanes) kept.push(...(await deleteLane(lane)))
  for (const { sessionId, isClosed } of thread.sessions) {
    if (!isClosed) continue
    kept.push(
      await keptIfFailed(`the record of session ${sessionId}`, async () => {
        const result = await window.electronAPI.sessionRecords.forget({ sessionId })
        return !('error' in result)
      })
    )
  }
  if (thread.taskId !== null) {
    const taskId = thread.taskId
    kept.push(
      await keptIfFailed(`the task ${thread.title}`, () => useTaskStore.getState().remove(taskId))
    )
  }
  useParkedThreads.getState().unpark(thread.key)
  const failed = kept.filter((what) => what !== null)
  if (failed.length > 0) {
    useToastStore
      .getState()
      .addToast({ type: 'error', message: `Some of it was kept: ${failed.join(', ')}.` })
  }
}

export function openLinkExternally(url: string): void {
  void window.electronAPI?.shell?.openExternal(url)
}

/** Starts the default agent as a tab in the thread's branch, telling it the ticket when there is one. */
export async function startAgentOnBranch(thread: WorkThread): Promise<void> {
  const projectId = leadSessionOf(thread)?.projectId
  if (!projectId) return
  const prompt = thread.ticketKey ? `Work on ${thread.ticketKey}: ${thread.title}` : null
  await startAgentInBranch({ projectId, title: thread.ticketKey ?? 'Agent', prompt })
}

/** Runs the extension's own "send to agent" for this thread, when one published it; null when none did. */
export function useSendToAgent(thread: WorkThread): (() => Promise<boolean>) | null {
  const asks = useHomeFeedStore((s) => s.asks)
  const ids = [thread.key, ...thread.facets.map((f) => workKeyId(f.workKey))]
  const ask = asks.find(
    (a) =>
      a.workKey !== null &&
      ids.includes(workKeyId(a.workKey)) &&
      a.actions.some((action) => action.id === SEND_TO_AGENT_ACTION)
  )
  return ask ? () => runFeedAction(ask.source, ask.id, SEND_TO_AGENT_ACTION) : null
}
