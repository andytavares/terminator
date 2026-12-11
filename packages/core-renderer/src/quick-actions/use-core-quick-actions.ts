import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useWorkspaceStore } from '../stores/workspace.store'
import { useSettingsStore } from '../stores/settings.store'
import { useIntegrationsStore } from '../stores/integrations.store'
import { useSessionStore } from '../stores/session.store'
import { useExtensionRegistry } from '../extensions/registry'
import { useTerminalSession } from '../hooks/useTerminalSession'
import { useSessionFacts, useIssue } from '../components/session/useSessionFacts'
import { revealSession } from '../terminal/navigate-to-session'
import { qualifiedBranchLabel } from '../sidebar/branch-display'
import { agentStateOf } from '../sidebar/agent-state'
import { useStartWorkStore } from '../components/home/start-work'
import { startChat } from '../terminal/chat'
import { useTaskSwitcher } from '../components/task-switcher/task-switcher.store'
import { useDeskSelection } from '../components/home/desk-selection'
import { useSessionRecordsStore } from '../stores/session-records.store'
import { useRunningEnvironment } from './use-running-environment'
import { openLinkExternally } from '../components/home/thread-actions'
import { useEnvironmentsStore } from '../stores/environments.store'
import type { Environment } from '../../../core-shared/src/schemas/environment.schema'
import { buildCoreActions, type CoreSessionSummary } from './core-actions'
import type { QuickActionTarget } from './use-active-scope'
import type { CoreActionDeps } from './core-actions'
import type {
  PaneSplitDirection,
  TerminalSession,
  Workspace,
} from '../../../core-shared/src/types/index'
import type { QuickAction } from './types'
import { cycleTab, reopenClosedTab } from './shortcut-behaviors'
import { useNavigationStore } from '../stores/navigation.store'
import { goBack, goForward } from '../stores/navigation-sync'
import { toggleBreakout } from '../terminal/breakout'
import { toggleSidebarMode } from '../components/sidebar/sidebar-mode'
import { openBugReport } from '../stores/bug-report.store'

/** What the app shell does on behalf of an action: its own dialogs, panes and toggles. */
export interface ShellCommands {
  onNewTab(): void
  onNewScratch(): void
  onEditNote(sessionId: string | null): void
  onLinkSession(sessionId: string): void
  onToggleOverview(): void
  onToggleSidebar(): void
  onOpenSettings(): void
  onToggleLog(): void
}

/** Sessions are offered in the existing palette rather than a second overlay. */
function usePaletteSessions(): CoreSessionSummary[] {
  const sessions = useSessionStore(useShallow((s) => ({ sessions: s.sessions }))).sessions
  const { workspaces, projectsByWorkspaceId } = useWorkspaceStore(
    useShallow((s) => ({
      workspaces: s.workspaces,
      projectsByWorkspaceId: s.projectsByWorkspaceId,
    }))
  )
  return useMemo(() => {
    const repoNameById = new Map(workspaces.map((w) => [w.id, w.name]))
    const projectName = new Map(
      [...projectsByWorkspaceId.values()]
        .flat()
        .map((p) => [p.id, qualifiedBranchLabel(p, repoNameById.get(p.workspaceId))])
    )
    return [...sessions.values()]
      .filter((s) => s.status !== 'closed' && !s.hidden)
      .map((s) => ({
        id: s.id,
        projectId: s.projectId,
        tabTitle: s.tabTitle,
        projectName: projectName.get(s.projectId) ?? '',
      }))
  }, [sessions, projectsByWorkspaceId, workspaces])
}

/** Quick Actions' issue actions follow the focused terminal's own resolved ticket — its own
 * link, else its branch's — rather than always the branch's. */
function useFocusedIssue(focusedSessionId: string | null) {
  const sessionFacts = useSessionFacts()
  const focusedFacts = focusedSessionId
    ? sessionFacts.find((f) => f.sessionId === focusedSessionId)
    : undefined
  const focusedWorkItem = focusedFacts?.workItem ?? null
  const issue = useIssue(focusedWorkItem?.ref ?? null)
  return useMemo(
    () => ({
      issue: issue ?? null,
      issueLink: focusedWorkItem
        ? { key: focusedWorkItem.ref.key, tracker: focusedWorkItem.ref.tracker }
        : null,
    }),
    [focusedWorkItem, issue]
  )
}

/** What the core actions act on: the focus, the stores' current state and the shell. */
interface CoreContext {
  /** The project Quick Actions acts in; null when none is focused. */
  projectId: string | null
  focusedSessionId: string | null
  activeWorkspaceId: string | null
  activeProjectId: string | null
  workspaces: Workspace[]
  sessions: Map<string, TerminalSession>
  issueLink: CoreActionDeps['issueLink']
  issue: { url: string } | null
  shell: ShellCommands
  terminals: ReturnType<typeof useTerminalSession>
  /** The worktree on screen's environment while it is up. */
  environment: Environment | null
}

type Handlers<Keys extends keyof CoreActionDeps> = Pick<CoreActionDeps, Keys>

function splitFocused(c: CoreContext, direction: PaneSplitDirection): void {
  if (!c.projectId) return
  const settings = useSettingsStore.getState().resolveSettings(c.activeWorkspaceId)
  const cwd = useWorkspaceStore.getState().resolveActiveCwd()
  void c.terminals.splitSession(c.projectId, direction, {
    cwd,
    scrollbackLimit: settings.terminal.scrollbackLimit,
  })
}

/** Closes the focused pane of a split, or else the tab on screen. */
function closePane(projectId: string | null): void {
  if (!projectId) return
  const store = useSessionStore.getState()
  const layout = store.getPaneLayout?.(projectId)
  const focusedId = store.getFocusedSession?.(projectId)
  if (layout && focusedId) {
    store.closeSplitLeaf(projectId, focusedId)
    void store.closeSession(focusedId)
  } else {
    const activeId = store.getActiveSessionForProject?.(projectId)
    if (activeId) void store.closeSession(activeId)
  }
}

function reopenLastClosed(c: CoreContext): void {
  const workspaces = useWorkspaceStore.getState()
  reopenClosedTab({
    resolveSettings: useSettingsStore.getState().resolveSettings,
    resolveActiveCwd: workspaces.resolveActiveCwd,
    activeWorkspaceId: workspaces.activeWorkspaceId,
    createSession: c.terminals.createSession,
  })
}

function terminalHandlers(
  c: CoreContext
): Handlers<
  | 'onNewTab'
  | 'onSplit'
  | 'onBreakOut'
  | 'onClosePane'
  | 'onClear'
  | 'onNewScratch'
  | 'onEditNote'
  | 'onCycleTab'
  | 'onReopenClosedTab'
> {
  return {
    onNewTab: c.shell.onNewTab,
    onSplit: (direction) => splitFocused(c, direction),
    onBreakOut: () => toggleBreakout(null),
    onClosePane: () => closePane(c.projectId),
    onClear: () => {
      if (c.focusedSessionId) window.electronAPI.terminal.input(c.focusedSessionId, '\x0c')
    },
    onNewScratch: c.shell.onNewScratch,
    onReopenClosedTab: () => reopenLastClosed(c),
    onEditNote: () => c.shell.onEditNote(c.focusedSessionId),
    // Within the project on screen, not the session's own: cycleTab leaves any other tab first.
    onCycleTab: (delta) => {
      if (c.projectId) cycleTab(c.projectId, delta, useSessionStore.getState())
    },
  }
}

/** Steps through the open sessions, most recently attended first. */
function cycleRecent(c: CoreContext, delta: number): void {
  const all = [...c.sessions.values()]
    .filter((s) => s.status !== 'closed' && !s.hidden)
    .sort((a, b) => (b.lastAttendedAt ?? 0) - (a.lastAttendedAt ?? 0))
  if (all.length < 2) return
  const idx = all.findIndex((s) => s.id === c.focusedSessionId)
  const next = all[((idx === -1 ? 0 : idx) + delta + all.length) % all.length]
  revealSession(next.id)
}

/** The waiting session after the focused one. */
function nextWaiting(c: CoreContext): void {
  const waiting = [...c.sessions.values()].filter((s) => agentStateOf(s) === 'awaiting-input')
  if (waiting.length === 0) return
  const idx = waiting.findIndex((s) => s.id === c.focusedSessionId)
  revealSession(waiting[(idx + 1) % waiting.length].id)
}

const showHome = (): void => useExtensionRegistry.getState().setActiveGlobalTab('core.home')
const showUsage = (): void => useExtensionRegistry.getState().setActiveGlobalTab('core.usage')

/** Home, with the drawer of the latest resumable conversation open when there is one. */
function showResumable(): void {
  showHome()
  const records = [...useSessionRecordsStore.getState().records.values()]
  if (records.some((r) => r.closedAt !== undefined && r.resumable)) {
    useDeskSelection.getState().requestResume()
  }
}

function sessionHandlers(
  c: CoreContext
): Handlers<'onCycleRecentSession' | 'onSelectSession' | 'onNextWaiting' | 'onResume' | 'onHome'> {
  return {
    onCycleRecentSession: (delta) => cycleRecent(c, delta),
    onSelectSession: (session) => revealSession(session.id),
    onNextWaiting: () => nextWaiting(c),
    onResume: showResumable,
    onHome: showHome,
  }
}

function cycleActiveWorkspace(c: CoreContext, delta: number): void {
  if (c.workspaces.length === 0) return
  const idx = c.workspaces.findIndex((w) => w.id === c.activeWorkspaceId)
  const next = c.workspaces[(idx + delta + c.workspaces.length) % c.workspaces.length]
  useWorkspaceStore.getState().setActiveWorkspace(next.id)
}

function workspaceHandlers(
  c: CoreContext
): Handlers<'onSwitchWorkspace' | 'onCycleWorkspace' | 'onLinkIssueBranch' | 'onViewIssue'> {
  const integrations = useIntegrationsStore.getState()
  return {
    onSwitchWorkspace: (id) => useWorkspaceStore.getState().setActiveWorkspace(id),
    onCycleWorkspace: (delta) => cycleActiveWorkspace(c, delta),
    onLinkIssueBranch: () => c.activeProjectId && integrations.openLinkDialog(c.activeProjectId),
    onViewIssue: () => c.activeProjectId && integrations.openDrawer(c.activeProjectId),
  }
}

function issueHandlers(c: CoreContext): Handlers<'onLinkIssue' | 'onCopyIssueKey' | 'onOpenIssue'> {
  return {
    onLinkIssue: () => c.focusedSessionId && c.shell.onLinkSession(c.focusedSessionId),
    onCopyIssueKey: () => c.issueLink && void navigator.clipboard?.writeText(c.issueLink.key),
    onOpenIssue: () => c.issue && void window.electronAPI.shell.openExternal(c.issue.url),
  }
}

function environmentHandlers(
  c: CoreContext
): Handlers<'hasEnvironment' | 'onOpenPreview' | 'onEnvironmentLogs' | 'onResetEnvironment'> {
  const worktree = c.environment?.worktree
  return {
    hasEnvironment: c.environment !== null,
    onOpenPreview: () => c.environment?.url && openLinkExternally(c.environment.url),
    onEnvironmentLogs: () => worktree && useEnvironmentsStore.getState().openPanel(worktree),
    // Opens the panel, whose Reset asks before it acts.
    onResetEnvironment: () => worktree && useEnvironmentsStore.getState().openPanel(worktree),
  }
}

function shellHandlers(
  shell: ShellCommands
): Handlers<'onOverview' | 'onUsage' | 'onToggleSidebar' | 'onOpenSettings' | 'onToggleLog'> {
  return {
    onOverview: shell.onToggleOverview,
    onUsage: showUsage,
    onToggleSidebar: shell.onToggleSidebar,
    onOpenSettings: shell.onOpenSettings,
    onToggleLog: shell.onToggleLog,
  }
}

type NavigationFacts = Pick<CoreActionDeps, 'canGoBack' | 'canGoForward' | 'hasClosedTab'>

function useNavigationFacts(): NavigationFacts {
  return useNavigationStore(
    useShallow((s) => ({
      canGoBack: s.cursor > 0,
      canGoForward: s.cursor < s.entries.length - 1,
      hasClosedTab: s.closedTabs.length > 0,
    }))
  )
}

function coreActionDeps(
  c: CoreContext,
  paletteSessions: CoreSessionSummary[],
  navigation: NavigationFacts
): CoreActionDeps {
  return {
    ...navigation,
    onGoBack: goBack,
    onGoForward: goForward,
    hasProjectFocused: !!c.projectId,
    hasTerminalFocused: !!c.focusedSessionId,
    activeWorkspaceId: c.activeWorkspaceId,
    workspaces: c.workspaces.map((w) => ({ id: w.id, name: w.name })),
    sessions: paletteSessions,
    issueLink: c.issueLink,
    issue: c.issue,
    ...terminalHandlers(c),
    ...sessionHandlers(c),
    ...workspaceHandlers(c),
    ...issueHandlers(c),
    ...environmentHandlers(c),
    ...shellHandlers(c.shell),
    onToggleSidebarMode: toggleSidebarMode,
    onStartWork: () => useStartWorkStore.getState().openLauncher(),
    onNewChat: () => void startChat(),
    onTaskSwitcher: () => useTaskSwitcher.getState().show(),
    canReportBug: window.electronAPI.bugReport?.capture !== undefined,
    onReportBug: () => openBugReport(),
  }
}

/** The focused session's issue, and the environment of the worktree on screen. */
function useFocusedFacts(focusedSessionId: string | null) {
  const issue = useFocusedIssue(focusedSessionId)
  const environment = useRunningEnvironment()
  return useMemo(() => ({ ...issue, environment }), [issue, environment])
}

/** The focus, the stores' state and the shell the core actions read, as one value. */
function useCoreContext(target: QuickActionTarget, shell: ShellCommands): CoreContext {
  const { projectId, focusedSessionId } = target
  const workspaceFocus = useWorkspaceStore(
    useShallow((s) => ({
      activeWorkspaceId: s.activeWorkspaceId,
      activeProjectId: s.activeProjectId,
      workspaces: s.workspaces,
    }))
  )
  const sessions = useSessionStore((s) => s.sessions)
  const terminals = useTerminalSession()
  const focusedFacts = useFocusedFacts(focusedSessionId)
  return useMemo(
    () => ({
      projectId,
      focusedSessionId,
      ...workspaceFocus,
      sessions,
      ...focusedFacts,
      shell,
      terminals,
    }),
    [projectId, focusedSessionId, workspaceFocus, sessions, focusedFacts, shell, terminals]
  )
}

export function useCoreQuickActions(
  target: QuickActionTarget,
  shell: ShellCommands
): QuickAction[] {
  const context = useCoreContext(target, shell)
  const paletteSessions = usePaletteSessions()
  const navigation = useNavigationFacts()
  return useMemo(
    () => buildCoreActions(coreActionDeps(context, paletteSessions, navigation)),
    [context, paletteSessions, navigation]
  )
}
