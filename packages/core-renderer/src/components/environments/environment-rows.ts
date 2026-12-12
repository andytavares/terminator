import type { SessionFacts } from '../../sidebar/session-facts'
import { folderOfProject } from '../../stores/workspace.store'
import type { Environment } from '../../../../core-shared/src/schemas/environment.schema'
import type { AgentState, Project, Workspace } from '../../../../core-shared/src/types/index'

// One row per environment with the sessions working in its worktree, for list_environments.
// Sessions live only in the renderer, so the join happens here.

export type EnvironmentSessionState = 'working' | 'needs-you' | 'at-prompt' | 'closed'

export interface EnvironmentSession {
  sessionId: string
  name: string
  agent: 'claude' | null
  state: EnvironmentSessionState
  resumable: boolean
}

export interface EnvironmentRow {
  worktree: string
  branch: string
  workspaceName: string | null
  workspaceColor: string | null
  state: Environment['state']
  startedAt: string | null
  url: string | null
  blocked: number
  reason: string | null
  sessions: EnvironmentSession[]
}

export interface EnvironmentRowsInput {
  environments: Environment[]
  facts: SessionFacts[]
  /** The folder a project runs in, as folderOfProject gives it. */
  folderOf: (projectId: string) => string | undefined
  projects: Project[]
  workspaces: Workspace[]
  /** Include environments that are down. */
  all?: boolean
}

const SESSION_STATE: Record<AgentState, EnvironmentSessionState> = {
  working: 'working',
  'awaiting-input': 'needs-you',
  idle: 'at-prompt',
  exited: 'at-prompt',
}

function environmentSessionOf(facts: SessionFacts): EnvironmentSession {
  return {
    sessionId: facts.sessionId,
    name: facts.name,
    agent: facts.agent?.agentId === 'claude' ? 'claude' : null,
    state: facts.isClosed ? 'closed' : SESSION_STATE[facts.state],
    resumable: facts.resumable,
  }
}

/** The branch and workspace of the project whose worktree it is, else the folder name. */
function projectPlace(input: EnvironmentRowsInput, worktree: string) {
  const project = input.projects.find((p) => p.worktreePath === worktree)
  const workspace = project && input.workspaces.find((w) => w.id === project.workspaceId)
  return {
    branch: project?.gitBranch ?? worktree.split('/').filter(Boolean).pop() ?? worktree,
    workspaceName: workspace?.name ?? null,
    workspaceColor: workspace?.color ?? null,
  }
}

/** The branch and workspace: from the first session in the worktree, else from its project. */
function placeOf(input: EnvironmentRowsInput, worktree: string, first: SessionFacts | undefined) {
  const fallback = projectPlace(input, worktree)
  if (first === undefined) return fallback
  return {
    branch: first.branch ?? fallback.branch,
    workspaceName: first.workspaceName ?? fallback.workspaceName,
    workspaceColor: first.workspaceColor ?? fallback.workspaceColor,
  }
}

function environmentRowOf(input: EnvironmentRowsInput, environment: Environment): EnvironmentRow {
  const { worktree, state, startedAt, url, blocked, reason } = environment
  // A closed session has no projectId; its snapshot still keeps the project it ran in.
  const inWorktree = input.facts.filter((f) => input.folderOf(f.snapshot.projectId) === worktree)
  return {
    worktree,
    ...placeOf(input, worktree, inWorktree[0]),
    state,
    startedAt,
    url,
    blocked,
    reason,
    sessions: inWorktree.map(environmentSessionOf),
  }
}

/** Every environment that is not down, or every one with `all`, with the sessions in its worktree. */
export function environmentRows(input: EnvironmentRowsInput): EnvironmentRow[] {
  return input.environments
    .filter((e) => input.all === true || e.state !== 'down')
    .map((e) => environmentRowOf(input, e))
}

/** The rows, with the projects and folders read from the workspace store's state. */
export function environmentRowsOf(
  workspace: Parameters<typeof folderOfProject>[0],
  rest: Pick<EnvironmentRowsInput, 'environments' | 'facts' | 'all'>
): EnvironmentRow[] {
  return environmentRows({
    ...rest,
    folderOf: (projectId) => folderOfProject(workspace, projectId),
    projects: [...workspace.projectsByWorkspaceId.values()].flat(),
    workspaces: workspace.workspaces,
  })
}
