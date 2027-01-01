import type { ExtensionAPI } from '@terminator/extension-sdk'
import type { DashboardPR } from '../schemas/pr-review.schema.js'
import { openPullRequestReview } from '../review-command.js'
import { projectForCheckout } from '../review/terminal-project.js'
import { runGit } from '../shell/run-git.js'
import { pullRequestId, reviewTarget, type FixAgents } from './feed.js'

/** What the action handler reaches: the api, the folder gh may run in, and the pull requests Home shows. */
interface ActionDeps {
  api: ExtensionAPI
  storage: string
  pullRequests: () => DashboardPR[]
  /** The agents sent to fix checks changed: Home's Open on a failing check goes to its agent. */
  onFixAgents?: (agents: FixAgents) => void
}

/** What an action handler runs with: the deps, and the agent tabs it has started. */
interface RunDeps extends ActionDeps {
  agentTabs: AgentTabs
}

/** The folder `branch` is checked out in, from `git worktree list --porcelain`.
 * @internal */
export function worktreeOfBranch(porcelain: string, branch: string): string | undefined {
  const block = porcelain
    .split('\n\n')
    .find((entry) => entry.split('\n').includes(`branch refs/heads/${branch}`))
  return block?.split('\n')[0].replace(/^worktree /, '')
}

function openReviewWindowFor(api: ExtensionAPI, pr: DashboardPR): void {
  openPullRequestReview(api, reviewTarget(pr))
}

const RUN_ID = /\/actions\/runs\/(\d+)/

/** gh args that open the first failing check's run, else the pull request's checks page. */
function logOpeningArgs(pr: DashboardPR): string[] {
  const detailsUrl = pr.checks?.find((check) => check.state === 'failed')?.detailsUrl
  const runId = detailsUrl ? RUN_ID.exec(detailsUrl)?.[1] : undefined
  return runId ? ['run', 'view', runId, '--web', '-R', pr.repo] : ['pr', 'checks', pr.url, '--web']
}

/** gh opens the page in the browser; the SDK has no other way to open a URL. */
async function openLog({ api, storage }: ActionDeps, pr: DashboardPR): Promise<void> {
  await api.shell.exec({ command: 'gh', args: logOpeningArgs(pr), cwd: storage })
}

/** The agent tabs this extension started, by pull request URL; an ended tab is dropped. */
type AgentTabs = Map<string, string>

/** The folder to open an agent tab in, and the pull request it fixes. */
interface AgentLaunch {
  folder: string
  pr: DashboardPR
}

/** Logs why nothing was sent, and tells the user: a click must never end in silence. */
function sendFailed(api: ExtensionAPI, pr: DashboardPR, reason: string): undefined {
  api.log.warn(`home: ${reason}; nothing sent to an agent`)
  api.notifications.showToast(
    'error',
    `Not sent to an agent: ${reason}.`,
    'sendToAgentFailed',
    () => openReviewWindowFor(api, pr)
  )
  return undefined
}

async function startAgentIn(api: ExtensionAPI, { folder, pr }: AgentLaunch) {
  const projectId = projectForCheckout(api.workspace, folder)
  if (!projectId) return sendFailed(api, pr, `no workspace project holds ${folder}`)
  const title = `Fix checks #${pr.number}`
  const started = await api.agents.start({ cwd: folder, tab: { projectId, title } })
  if (!started) return sendFailed(api, pr, `the agent did not start in ${folder}`)
  return started.sessionId
}

/** The folder the pull request's branch is checked out in, when it has a local checkout. */
export async function worktreeFolderOf(pr: DashboardPR): Promise<string | undefined> {
  const branch = pr.headRefName ?? ''
  if (!pr.localRepoRoot || !branch) return undefined
  return worktreeOfBranch(
    await runGit(pr.localRepoRoot, ['worktree', 'list', '--porcelain']),
    branch
  )
}

/** The folder the agent works in, and what it is told. */
interface FixBrief {
  folder: string
  message: string
}

/** The branch's worktree; else the main checkout, told to add a worktree rather than switch. */
async function fixBriefOf(pr: DashboardPR): Promise<FixBrief | undefined> {
  const message = `Checks are failing on ${pr.url}. Find the failing checks, fix them and push.`
  const folder = await worktreeFolderOf(pr)
  if (folder) return { folder, message }
  if (!pr.localRepoRoot || !pr.headRefName) return undefined
  const setup =
    `The branch ${pr.headRefName} is not checked out on this machine. Run \`git worktree add\` ` +
    `for it beside this checkout and work there; do not switch this checkout's branch.`
  return { folder: pr.localRepoRoot, message: `${setup} ${message}` }
}

async function sendToAgent(deps: RunDeps, pr: DashboardPR): Promise<void> {
  const { api, agentTabs } = deps
  const brief = await fixBriefOf(pr)
  if (!brief) return sendFailed(api, pr, `${pr.repo} has no local checkout`)
  const { folder, message } = brief
  const key = pr.url
  const sessionId = agentTabs.get(key) ?? (await startAgentIn(api, { folder, pr }))
  if (!sessionId) return
  if (!agentTabs.has(key)) {
    agentTabs.set(key, sessionId)
    deps.onFixAgents?.(new Map(agentTabs))
    api.agents.onEnd(sessionId, () => {
      agentTabs.delete(key)
      deps.onFixAgents?.(new Map(agentTabs))
    })
  }
  void api.agents.prompt(sessionId, message)
}

const ACTIONS: Record<string, (deps: RunDeps, pr: DashboardPR) => void | Promise<void>> = {
  'start-review': ({ api }, pr) => openReviewWindowFor(api, pr),
  'open-log': openLog,
  'send-to-agent': sendToAgent,
  // No SDK call focuses one agent tab; raising the window is as near as an extension gets.
  'open-agent': ({ api }) => api.window.raise(),
}

/** The handler for `api.home.onAction`; the item id is `<kind>:<owner/name>#<number>`. */
export function createHomeActionHandler(deps: ActionDeps) {
  const runDeps: RunDeps = { ...deps, agentTabs: new Map() }
  return async (itemId: string, actionId: string): Promise<void> => {
    const pr = deps.pullRequests().find((p) => pullRequestId(p) === itemId.replace(/^[a-z]+:/, ''))
    const run = ACTIONS[actionId]
    if (!pr || !run) return deps.api.log.warn(`home: no ${actionId} for ${itemId}`)
    await run(runDeps, pr)
  }
}
