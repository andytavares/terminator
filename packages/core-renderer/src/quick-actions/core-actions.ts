import type { QuickAction } from './types'

export interface CoreSessionSummary {
  id: string
  projectId: string
  tabTitle: string
  projectName: string
}

interface CoreWorkspaceSummary {
  id: string
  name: string
}

interface CoreIssueLink {
  key: string
  tracker: 'linear'
}

export interface CoreActionDeps {
  /** A branch/project is focused (a tab bar could show, even with no session open yet). */
  hasProjectFocused: boolean
  /** A terminal session is open and focused within that project. */
  hasTerminalFocused: boolean
  activeWorkspaceId: string | null
  workspaces: CoreWorkspaceSummary[]
  sessions: CoreSessionSummary[]
  issueLink: CoreIssueLink | null
  issue: { url: string } | null

  onNewTab(): void
  onSplit(direction: 'vertical' | 'horizontal'): void
  onBreakOut(): void
  onClosePane(): void
  onClear(): void
  onNewScratch(): void
  onEditNote(): void
  onCycleTab(delta: number): void
  onCycleRecentSession(delta: number): void
  onSelectSession(session: { id: string; projectId: string }): void
  onNextWaiting(): void
  onResume(): void
  onSwitchWorkspace(workspaceId: string): void
  onCycleWorkspace(delta: number): void
  /** Links the focused terminal's own session — not its branch. */
  onLinkIssue(): void
  /** The old "Link issue" behaviour: links the focused branch. */
  onLinkIssueBranch(): void
  onViewIssue(): void
  onCopyIssueKey(): void
  onOpenIssue(): void
  onHome(): void
  onTaskSwitcher(): void
  onStartWork(): void
  onNewChat(): void
  onOverview(): void
  onUsage(): void
  onToggleSidebar(): void
  onToggleSidebarMode(): void
  onOpenSettings(): void
  onToggleLog(): void
  /** Bug reports exist in this window: the desktop app, not the remote. */
  canReportBug: boolean
  /** The worktree on screen has an environment that is up. */
  hasEnvironment: boolean
  onReportBug(): void
  onOpenPreview(): void
  onEnvironmentLogs(): void
  onResetEnvironment(): void
  canGoBack: boolean
  canGoForward: boolean
  hasClosedTab: boolean
  onGoBack(): void
  onGoForward(): void
  onReopenClosedTab(): void
}

const NO_TERMINAL = 'No terminal focused'
const NO_PROJECT = 'No project focused'
const NO_ISSUE = 'No linked issue'
const NOTHING_BEFORE = 'Nothing to go back to'
const NOTHING_AFTER = 'Nothing to go forward to'
const NOTHING_CLOSED = 'No closed tab to reopen'
const NO_ENVIRONMENT = 'This worktree has no running environment'

/**
 * One core action as data: what it is called, where it sits, what it needs
 * focused, and which handler it runs. `requires` decides `disabledReason`:
 * `issue` needs a focused project with a linked issue.
 */
interface CoreActionSpec {
  id: string
  label: string | ((deps: CoreActionDeps) => string)
  group: string
  mnemonic?: string
  shortcut?: string
  requires?: 'terminal' | 'project' | 'issue'
  /** Closes, clears or deletes something. */
  destructive?: true
  /** Disabled with this reason when it returns one; checked after `requires`. */
  unavailable?(deps: CoreActionDeps): string | undefined
  run(deps: CoreActionDeps): void
}

const TERMINAL_ACTIONS: CoreActionSpec[] = [
  {
    id: 'core.new-tab',
    label: 'New tab',
    group: 'terminal',
    mnemonic: 't',
    shortcut: '⌘T',
    requires: 'project',
    run: (d) => d.onNewTab(),
  },
  {
    id: 'core.reopen-closed-tab',
    label: 'Reopen closed tab',
    group: 'terminal',
    mnemonic: 'e',
    shortcut: '⌘⌥T',
    unavailable: (d) => (d.hasClosedTab ? undefined : NOTHING_CLOSED),
    run: (d) => d.onReopenClosedTab(),
  },
  {
    id: 'core.split-vertical',
    label: 'Split right',
    group: 'terminal',
    mnemonic: 'd',
    shortcut: '⌘D',
    requires: 'terminal',
    run: (d) => d.onSplit('vertical'),
  },
  {
    id: 'core.split-horizontal',
    label: 'Split down',
    group: 'terminal',
    mnemonic: 'D',
    shortcut: '⌘⇧D',
    requires: 'terminal',
    run: (d) => d.onSplit('horizontal'),
  },
  {
    id: 'core.break-out',
    label: 'Move to its own window',
    group: 'terminal',
    mnemonic: 'o',
    shortcut: '⌘⇧O',
    requires: 'terminal',
    run: (d) => d.onBreakOut(),
  },
  {
    id: 'core.close-tab',
    label: 'Close pane',
    group: 'terminal',
    mnemonic: 'w',
    shortcut: '⌘W',
    requires: 'terminal',
    destructive: true,
    run: (d) => d.onClosePane(),
  },
  {
    id: 'core.clear',
    label: 'Clear',
    group: 'terminal',
    mnemonic: 'k',
    shortcut: '⌘K',
    requires: 'terminal',
    destructive: true,
    run: (d) => d.onClear(),
  },
  {
    id: 'core.new-scratch',
    label: 'New scratch terminal',
    group: 'terminal',
    mnemonic: 'n',
    shortcut: '⌘⇧T',
    run: (d) => d.onNewScratch(),
  },
  {
    id: 'core.edit-note',
    label: 'Edit session note',
    group: 'terminal',
    mnemonic: 'i',
    shortcut: '⌘I',
    requires: 'terminal',
    run: (d) => d.onEditNote(),
  },
  {
    id: 'core.prev-tab',
    label: 'Previous tab',
    group: 'terminal',
    mnemonic: '[',
    shortcut: '⌘←',
    requires: 'terminal',
    run: (d) => d.onCycleTab(-1),
  },
  {
    id: 'core.next-tab',
    label: 'Next tab',
    group: 'terminal',
    mnemonic: ']',
    shortcut: '⌘→',
    requires: 'terminal',
    run: (d) => d.onCycleTab(1),
  },
  {
    id: 'core.cycle-recent-prev',
    label: 'Previous recent session',
    group: 'terminal',
    mnemonic: 'p',
    shortcut: '⌘[',
    run: (d) => d.onCycleRecentSession(-1),
  },
  {
    id: 'core.cycle-recent-next',
    label: 'Next recent session',
    group: 'terminal',
    mnemonic: 'r',
    shortcut: '⌘]',
    run: (d) => d.onCycleRecentSession(1),
  },
]

const RESUME: CoreActionSpec = {
  id: 'core.resume',
  label: 'Resume a conversation…',
  group: 'sessions',
  mnemonic: 'r',
  run: (d) => d.onResume(),
}

const linkedIssueKey = (d: CoreActionDeps): string | undefined => d.issueLink?.key

const NAVIGATE_ACTIONS: CoreActionSpec[] = [
  {
    id: 'core.go-back',
    label: 'Go back',
    group: 'navigate',
    mnemonic: 'b',
    shortcut: '⌘⌥←',
    unavailable: (d) => (d.canGoBack ? undefined : NOTHING_BEFORE),
    run: (d) => d.onGoBack(),
  },
  {
    id: 'core.go-forward',
    label: 'Go forward',
    group: 'navigate',
    mnemonic: 'f',
    shortcut: '⌘⌥→',
    unavailable: (d) => (d.canGoForward ? undefined : NOTHING_AFTER),
    run: (d) => d.onGoForward(),
  },
]

const WORKSPACE_ACTIONS: CoreActionSpec[] = [
  {
    id: 'core.cycle-workspace-next',
    label: 'Next workspace',
    group: 'workspace',
    mnemonic: '=',
    shortcut: '⌘=',
    run: (d) => d.onCycleWorkspace(1),
  },
  {
    id: 'core.cycle-workspace-prev',
    label: 'Previous workspace',
    group: 'workspace',
    mnemonic: '-',
    shortcut: '⌘-',
    run: (d) => d.onCycleWorkspace(-1),
  },
  // Targets the focused terminal's own session — the branch's link is
  // "Link issue to branch", below.
  {
    id: 'core.link-issue',
    label: (d) => (d.issueLink ? 'Change linked ticket' : 'Link ticket'),
    group: 'workspace',
    mnemonic: 'l',
    requires: 'terminal',
    run: (d) => d.onLinkIssue(),
  },
  {
    id: 'core.link-issue-branch',
    label: 'Link ticket to branch',
    group: 'workspace',
    mnemonic: 'k',
    requires: 'project',
    run: (d) => d.onLinkIssueBranch(),
  },
  {
    id: 'core.view-issue',
    label: (d) => (d.issueLink ? `View ${linkedIssueKey(d)}` : 'View linked ticket'),
    group: 'workspace',
    mnemonic: 'v',
    requires: 'issue',
    run: (d) => d.onViewIssue(),
  },
  {
    id: 'core.copy-issue-key',
    label: (d) => (d.issueLink ? `Copy ticket key (${linkedIssueKey(d)})` : 'Copy ticket key'),
    group: 'workspace',
    mnemonic: 'c',
    requires: 'issue',
    run: (d) => d.onCopyIssueKey(),
  },
  {
    id: 'core.open-issue',
    label: (d) => (d.issueLink ? `Open ${linkedIssueKey(d)} in Linear` : 'Open ticket in tracker'),
    group: 'workspace',
    mnemonic: 'o',
    requires: 'issue',
    run: (d) => d.onOpenIssue(),
  },
]

const TOP_ACTIONS: CoreActionSpec[] = [
  {
    id: 'core.start-work',
    label: 'Start work',
    group: 'top',
    mnemonic: 'n',
    shortcut: '⌘N',
    run: (d) => d.onStartWork(),
  },
  {
    id: 'core.new-chat',
    label: 'New chat',
    group: 'top',
    mnemonic: 'c',
    shortcut: '⌘⌥N',
    run: (d) => d.onNewChat(),
  },
  {
    id: 'core.open-home',
    label: 'Home',
    group: 'top',
    mnemonic: 'h',
    shortcut: '⌘⇧H',
    run: (d) => d.onHome(),
  },
  {
    id: 'core.switch-task',
    label: 'Switch task',
    group: 'top',
    mnemonic: 'j',
    shortcut: '⌘J',
    run: (d) => d.onTaskSwitcher(),
  },
  {
    id: 'core.toggle-overview',
    label: 'Overview',
    group: 'top',
    mnemonic: 'o',
    shortcut: '⌘⇧E',
    run: (d) => d.onOverview(),
  },
  {
    id: 'core.open-usage',
    label: 'Usage',
    group: 'top',
    mnemonic: 'u',
    run: (d) => d.onUsage(),
  },
  {
    id: 'core.next-waiting',
    label: 'Next that needs you',
    group: 'top',
    mnemonic: 'a',
    shortcut: '⌘⇧A',
    run: (d) => d.onNextWaiting(),
  },
  {
    id: 'core.toggle-sidebar',
    label: 'Toggle sidebar',
    group: 'top',
    mnemonic: 'b',
    shortcut: '⌘B',
    run: (d) => d.onToggleSidebar(),
  },
  {
    id: 'core.toggle-sidebar-inbox',
    label: 'Switch sidebar: Tree / Inbox',
    group: 'top',
    run: (d) => d.onToggleSidebarMode(),
  },
  {
    id: 'core.open-settings',
    label: 'Settings',
    group: 'top',
    mnemonic: ',',
    shortcut: '⌘,',
    run: (d) => d.onOpenSettings(),
  },
  {
    id: 'core.toggle-log',
    label: 'Toggle log window',
    group: 'top',
    shortcut: '⌘⇧L',
    run: (d) => d.onToggleLog(),
  },
  {
    id: 'core.report-bug',
    label: 'Report a bug',
    group: 'top',
    // Help › Report a Bug…, a menu accelerator.
    shortcut: '⌘⇧B',
    unavailable: (d) => (d.canReportBug ? undefined : 'Report bugs from the desktop app'),
    run: (d) => d.onReportBug(),
  },
]

const noEnvironment = (d: CoreActionDeps): string | undefined =>
  d.hasEnvironment ? undefined : NO_ENVIRONMENT

const ENVIRONMENT_ACTIONS: CoreActionSpec[] = [
  {
    id: 'core.open-preview',
    label: 'Open preview',
    group: 'workspace',
    unavailable: noEnvironment,
    run: (d) => d.onOpenPreview(),
  },
  {
    id: 'core.environment-logs',
    label: 'Environment logs',
    group: 'workspace',
    unavailable: noEnvironment,
    run: (d) => d.onEnvironmentLogs(),
  },
  {
    id: 'core.reset-environment',
    label: 'Reset environment',
    group: 'workspace',
    destructive: true,
    unavailable: noEnvironment,
    run: (d) => d.onResetEnvironment(),
  },
]

function disabledReason(
  requires: CoreActionSpec['requires'],
  deps: CoreActionDeps
): string | undefined {
  if (requires === 'terminal') return deps.hasTerminalFocused ? undefined : NO_TERMINAL
  if (!deps.hasProjectFocused) return NO_PROJECT
  return requires === 'issue' && !deps.issueLink ? NO_ISSUE : undefined
}

function actionOf(spec: CoreActionSpec, deps: CoreActionDeps): QuickAction {
  const { label, requires, unavailable, run, ...shown } = spec
  const disabledReasonOf =
    (requires === undefined ? undefined : disabledReason(requires, deps)) ?? unavailable?.(deps)
  return {
    ...shown,
    label: typeof label === 'function' ? label(deps) : label,
    ...(disabledReasonOf === undefined ? {} : { disabledReason: disabledReasonOf }),
    run: () => run(deps),
  }
}

/** The first nine open sessions, numbered 1–9. */
function coreSessionActions(deps: CoreActionDeps): QuickAction[] {
  return deps.sessions.slice(0, 9).map((session, i) => ({
    id: `session:${session.id}`,
    label: session.tabTitle,
    group: 'sessions',
    mnemonic: String(i + 1),
    description: session.projectName,
    run: () => deps.onSelectSession(session),
  }))
}

/** The first nine workspaces, on ⌘1–⌘9. */
function switchWorkspaceActions(deps: CoreActionDeps): QuickAction[] {
  return deps.workspaces.slice(0, 9).map((ws, i) => ({
    id: `core.switch-workspace-${ws.id}`,
    label: `Switch to ${ws.name}`,
    group: 'workspace',
    mnemonic: String(i + 1),
    shortcut: `⌘${i + 1}`,
    run: () => deps.onSwitchWorkspace(ws.id),
  }))
}

export function buildCoreActions(deps: CoreActionDeps): QuickAction[] {
  const fromSpecs = (specs: CoreActionSpec[]) => specs.map((spec) => actionOf(spec, deps))
  return [
    ...fromSpecs(TERMINAL_ACTIONS),
    ...coreSessionActions(deps),
    actionOf(RESUME, deps),
    ...switchWorkspaceActions(deps),
    ...fromSpecs(NAVIGATE_ACTIONS),
    ...fromSpecs(WORKSPACE_ACTIONS),
    ...fromSpecs(ENVIRONMENT_ACTIONS),
    ...fromSpecs(TOP_ACTIONS),
  ]
}
