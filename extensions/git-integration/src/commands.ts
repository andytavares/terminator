import type { ExtensionAPI, Disposable, CommandContext } from '@terminator/extension-sdk'
import { pushBranch, pullFastForward } from './git/git-service.js'

const PUSH_ERROR_MESSAGES: Record<string, string> = {
  NO_UPSTREAM: 'Push failed — no upstream branch set.',
  REJECTED: 'Push rejected — pull changes first.',
}

/** What a command asked the Git view to do, kept for a view that does not exist yet. */
export interface ViewRequest {
  kind: 'commit' | 'pull-request' | 'write-message'
  repoRoot: string
}

const VIEW_REQUEST_CHANNEL: Record<ViewRequest['kind'], string> = {
  commit: 'git:focus-commit-message',
  'pull-request': 'git:open-pr-dialog',
  'write-message': 'git:write-commit-message',
}
const PENDING_REQUEST_MS = 5000
let pendingRequest: ViewRequest | null = null
let pendingTimer: ReturnType<typeof setTimeout> | null = null

/** Brings the Git tab forward and asks its view to act. An open view hears the broadcast; one the
 *  tab is only now creating collects it on mount (consumePendingViewRequest), within five seconds,
 *  as Notepad and Foundry do for the same race. */
function requestOfView(api: ExtensionAPI, request: ViewRequest): void {
  api.window.showSelf('project')
  api.window.raise()
  api.window.focusSelf('project')
  api.window.broadcast(VIEW_REQUEST_CHANNEL[request.kind], { repoRoot: request.repoRoot })
  pendingRequest = request
  if (pendingTimer !== null) clearTimeout(pendingTimer)
  pendingTimer = setTimeout(() => {
    pendingRequest = null
    pendingTimer = null
  }, PENDING_REQUEST_MS)
}

/** The request a command left for the Git view, once. */
export function consumePendingViewRequest(): ViewRequest | null {
  const request = pendingRequest
  pendingRequest = null
  return request
}

/** Asks the Git view to act on the command's repository. */
function viewCommand(api: ExtensionAPI, kind: ViewRequest['kind']) {
  return (ctx: CommandContext) => {
    if (ctx.repoRoot) requestOfView(api, { kind, repoRoot: ctx.repoRoot })
  }
}

/** Opens the Git tab on the project a command ran in. Only showing its terminal selects a project,
 *  and that leaves every tab, so the Git tab comes second. */
function openGitTab(api: ExtensionAPI, sessionId: string | null): void {
  if (sessionId) api.window.broadcast('terminal:navigate-to-session', { sessionId })
  api.window.showSelf('project')
}

function pushCommand(api: ExtensionAPI) {
  return async (ctx: CommandContext) => {
    if (!ctx.repoRoot) return
    const result = await pushBranch(ctx.repoRoot)
    const openRepo = () => openGitTab(api, ctx.sessionId)
    if ('error' in result) {
      const message = PUSH_ERROR_MESSAGES[result.error] ?? `Push failed: ${result.error}`
      api.notifications.showToast('error', message, 'pushFailed', openRepo)
      return
    }
    const message = `Pushed ${result.branch} to ${result.remote}`
    api.notifications.showToast('success', message, 'pushSucceeded', openRepo)
  }
}

function pullCommand(api: ExtensionAPI) {
  return async (ctx: CommandContext) => {
    if (!ctx.repoRoot) return
    const result = await pullFastForward(ctx.repoRoot)
    const openRepo = () => openGitTab(api, ctx.sessionId)
    if ('error' in result) {
      api.notifications.showToast('error', `Pull failed: ${result.error}`, 'pullFailed', openRepo)
      return
    }
    api.notifications.showToast('success', `Pulled ${result.branch}`, 'pullSucceeded', openRepo)
  }
}

const GIT_COMMAND = { requires: 'repo', category: 'Git' } as const

export function registerQuickActionCommands(api: ExtensionAPI): Disposable[] {
  const registerGitCommand: ExtensionAPI['commands']['register'] = (spec, handler) =>
    api.commands.register(spec, handler)
  return [
    registerGitCommand(
      { id: 'commit', label: 'Commit…', mnemonic: 'c', ...GIT_COMMAND },
      viewCommand(api, 'commit')
    ),
    registerGitCommand(
      { id: 'push', label: 'Push', mnemonic: 'p', ...GIT_COMMAND },
      pushCommand(api)
    ),
    registerGitCommand(
      { id: 'pull', label: 'Pull', mnemonic: 'l', ...GIT_COMMAND },
      pullCommand(api)
    ),
    registerGitCommand(
      { id: 'create-pr', label: 'Create PR…', mnemonic: 'r', ...GIT_COMMAND },
      viewCommand(api, 'pull-request')
    ),
    registerGitCommand(
      { id: 'write-commit-message', label: 'Write commit message', mnemonic: 'w', ...GIT_COMMAND },
      viewCommand(api, 'write-message')
    ),
    registerGitCommand(
      { id: 'commit-and-open-pr', label: 'Commit and open PR…', mnemonic: 'o', ...GIT_COMMAND },
      viewCommand(api, 'pull-request')
    ),
  ]
}
