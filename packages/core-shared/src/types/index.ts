export type { NotificationTarget } from '../notifications/resolve-targets'
export { SESSION_ID } from '../session-id'
import type { AgentAsk } from '../agent-sessions/ask'
import type { NotificationTarget, NotificationType } from '../notifications/resolve-targets'

export interface NotificationAction {
  id: string
  label: string
}

/** A notification as the main process sends it to the renderer. */
export interface SerializedNotification {
  id: string
  type: NotificationType
  title: string
  message?: string
  timestamp: number
  source?: string
  actions?: NotificationAction[]
  /** Whether clicking the row goes anywhere. False for a bare report. */
  clickable?: boolean
  targets: NotificationTarget[]
}

export interface Workspace {
  id: string
  name: string
  folderPath: string
  color: string
  tags: string[]
  createdAt: string
  updatedAt: string
}

export interface Project {
  id: string
  workspaceId: string
  name: string
  /** Git branch this project tracks. Undefined for non-git projects. */
  gitBranch?: string
  /** Filesystem path for this project's working tree. Defaults to workspace.folderPath. */
  worktreePath?: string
  /** True when this project was created as a git worktree (branch is fixed). */
  isWorktree: boolean
  createdAt: string
  updatedAt: string
}

export interface Branch {
  name: string
  isCurrent: boolean
  isRemote: boolean
}

export interface WorktreeInfo {
  path: string
  branch: string
  isMain: boolean
  head: string
  /** Checked out at a commit, with no branch. `branch` reads 'HEAD'. */
  detached: boolean
  /** Git would remove its record with `git worktree prune`: the folder is gone. */
  prunable: boolean
  /** `git worktree lock` holds it: git refuses to remove or prune it until unlocked. */
  locked: boolean
}

type SessionStatus = 'active' | 'backgrounded' | 'closed'
type SessionType = 'human' | 'agent'

/**
 * What a session appears to be doing. Derived on read from the bell, byte-flow
 * and exit signals — see packages/core-renderer/src/sidebar/agent-state.ts. `awaiting-input`
 * is a heuristic and under-reports: core cannot consume an extension's agent
 * hooks, and a shell-launched agent emits none.
 */
export type AgentState = 'working' | 'awaiting-input' | 'idle' | 'exited'

export interface TerminalSession {
  id: string
  projectId: string
  tabTitle: string
  /** Who named the tab, when someone did after it opened: the operator, or the app from its first prompt. */
  titleSource?: 'operator' | 'automatic'
  /** The page or pull request an automatic name came from. */
  titleLink?: { title?: string; url?: string }
  status: SessionStatus
  type: SessionType
  scrollbackLimit: number
  /** The folder the terminal opened in (renderer-side; absent for adopted sessions). */
  cwd?: string
  /** What the tab draws: a terminal (absent) or an ACP agent's transcript, which has no PTY or xterm. */
  surface?: 'terminal' | 'agent'
  /** A scheduled run's session, kept out of the tab bar and sidebar until someone views it. */
  hidden?: boolean
  createdAt: string
  closedAt?: string
  parentSessionId?: string
  /** Unseen bell rings for this session (renderer-side view state). */
  bellCount?: number
  /** True while output is streaming (renderer-side view state). */
  busy?: boolean
  /**
   * Epoch ms of the last PTY output. Renderer-side view state, never
   * serialised — epoch ms rather than the ISO strings used by createdAt and
   * closedAt because it is compared against Date.now() on every row render.
   */
  lastActivityAt: number
  /** Epoch ms of when this session last became the visible one (renderer-side view state). */
  lastAttendedAt?: number
  /** Derived from bell/busy/exit, never stored authoritatively (renderer-side view state). */
  agentState: AgentState
  /** The shell the main process spawned. Absent for adopted sessions, whose shell is not reported. */
  shell?: string
  /** The last non-empty visible row at the last busy → idle (renderer-side view state). */
  latestLine?: string
  /** A numbered-choice prompt read off the visible screen at the last busy → idle (renderer-side view state). */
  choicePrompt?: ChoicePrompt
  /** What the agent said it is waiting on, from its Notification hook (renderer-side view state). */
  agentAsk?: AgentAsk
  /** Whether the agent is mid-turn, from its UserPromptSubmit and Stop hooks; undefined until this terminal reports one (renderer-side view state). */
  agentTurn?: boolean
  /** Epoch ms of when the agent's turn began, as this window saw it (renderer-side view state). */
  agentTurnStartedAt?: number
  /** Epoch ms of when the agent's last turn ended, from its Stop hook (renderer-side view state). */
  agentTurnEndedAt?: number
  /** Epoch ms of when the bell or a screen choice began to ask, until neither remains (renderer-side view state). */
  askedAt?: number
}

/** One option in a numbered-choice prompt, numbered as on screen. */
export interface ChoiceOption {
  number: number
  label: string
  /** What the agent said the choice means, when its question hook named it. */
  description?: string
}

/** A numbered-choice question an agent is showing, as parsed from the terminal screen. */
export interface ChoicePrompt {
  question: string
  options: ChoiceOption[]
}

type ExtensionStatus = 'enabled' | 'disabled' | 'error'

interface ExtensionSurfaceContribution {
  label: string
  icon?: string
  view?: string
  defaultOpen?: boolean
}

interface ExtensionContributes {
  globalTab?: ExtensionSurfaceContribution & { ownNavigation?: boolean; caption?: string }
  workspaceTab?: ExtensionSurfaceContribution
  projectTab?: ExtensionSurfaceContribution
  sidebarPanel?: ExtensionSurfaceContribution
  insightsSection?: ExtensionSurfaceContribution
  windowViews?: Array<{ id: string; view: string }>
  commands?: Array<{
    id: string
    label: string
    shortcut?: string
    description?: string
    mnemonic?: string
    requires?: 'repo' | 'session'
  }>
  quickActions?: { group?: { mnemonic?: string; label: string } }
  /** Ways to run work from the Start work launcher; `command` is one of the extension's command ids. */
  startWorkOptions?: Array<{ id: string; label: string; description: string; command: string }>
  /** Controls and actions the extension counts under its id (SDK 6.1.0). */
  usage?: Array<{ id: string; label: string }>
  /** Keys of the extension's own folder settings whose directories its git and gh may run in. */
  shellRoots?: string[]
}

export interface Extension {
  id: string
  name: string
  version: string
  description: string
  entryPoint: string
  status: ExtensionStatus
  installedAt: string
  errorMessage?: string
  /** ext:// URL for the extension's renderer entry point, if the manifest declares one. */
  rendererUrl?: string
  /** Parsed contributes block from manifest.json, if present. */
  contributes?: ExtensionContributes
}

export type {
  ActionUsage,
  AgentsSettings,
  CustomAction,
  CustomActionKind,
  CustomActionTarget,
  DirectUse,
  GlobalSettings,
  QuickActionsSettings,
  WorkspaceSettings,
} from '../schemas/settings.schema'

export interface SystemMetrics {
  cpuPercent: number
  memUsedBytes: number
  memTotalBytes: number
  netInBytesPerSec: number
  netOutBytesPerSec: number
}

export interface ProcessMetrics {
  pid: number
  cpuPercent: number
  rssBytes: number
}

export type PaneSplitDirection = 'horizontal' | 'vertical'

export type PaneNode =
  | { type: 'leaf'; sessionId: string }
  | {
      type: 'split'
      id: string
      direction: PaneSplitDirection
      ratio: number
      first: PaneNode
      second: PaneNode
    }

export const SCRATCH_PROJECT_ID = '00000000-0000-0000-0000-000000000000'

// ── Issue tracker integrations (feature 031) ─────────────────────────────────
//
// One shape for every tracker. A provider converts its tracker's wire format
// into these types and nothing downstream knows which tracker it came from —
// except where the operator needs to be told, which is why `tracker` is on
// every issue, link and connection.

import type { TrackerId } from '@terminator/extension-sdk'

export type {
  TrackerId,
  TrackerErrorKind,
  MineSelector,
  TrackerAccount,
  TrackerConnection,
  IssueStateType,
  IssueState,
  IssueComment,
  IssueSummary,
  Issue,
  IssueLink,
  TrackerFailure,
  IssueListResult,
} from '@terminator/extension-sdk'

/** Derived, never authored. Rebuilt when the link, issue, or toggle changes. */
export interface AgentContext {
  projectId: string
  tracker: TrackerId
  key: string
  /** Exactly what a session receives, and what the drawer previews. */
  markdown: string
  chars: number
  truncated: boolean
  builtAt: string
}

/** A ticket in a connected tracker, by key alone. */
export interface WorkItemRef {
  tracker: TrackerId
  key: string
}

/**
 * The facts about a session that are copied into its record, so a closed
 * session still reads correctly after its project or workspace is gone.
 */
export interface SessionSnapshot {
  sessionId: string
  projectId: string
  workspaceName: string | null
  projectName: string | null
  branch: string | null
  tabTitle: string
  shell: string | null
  startedAt: string
}

/**
 * One agent conversation, as the agent itself reported it.
 *
 * `sessionId` is the agent's own identifier and survives resuming. `transport`
 * says how it was run: `tui` is the `claude` program in a terminal, `acp` an
 * agent tab. A transcript is the agent's file; an agent without one has none.
 */
export interface AgentConversation {
  agentId: string
  transport: 'tui' | 'acp'
  sessionId: string
  transcriptPath: string | null
  cwd: string
  /** The branch the agent's folder was on when it reported; null when unknown or in another repository. */
  branch: string | null
  capturedAt: string
  /** The folders the agent works in beside `cwd`; absent when it works in `cwd` only. */
  additionalDirectories?: string[]
}

/** One answer a question offers. `value` is what the answer sends back. */
export interface AgentQuestionChoice {
  value: string
  title: string
  description: string | null
}

/** One field of an agent's form: a pick of one choice, of several, or free text. */
export interface AgentQuestionField {
  /** The key the answer's content holds this field's value under. */
  key: string
  input: 'one' | 'many' | 'text'
  title: string | null
  description: string | null
  /** Empty for free text. */
  choices: AgentQuestionChoice[]
}

/** A form an agent asks a person to fill in (ACP `elicitation/create`), such as Claude's
 * questions. Core-only: extensions see permission asks alone. */
export interface AgentQuestionsAsk {
  sessionId: string
  /** Pass to `answerQuestions`. */
  requestId: string
  message: string
  fields: AgentQuestionField[]
}

/** The answer to a questions ask: each field's value by its key. */
export type AgentQuestionsContent = Record<string, string | string[]>

/** Something an agent made and handed back as a link: a page its Artifact tool published, or a
 * pull request its `gh pr create` opened. Read from the agent's transcript. */
export interface AgentOutput {
  kind: 'page' | 'pull-request'
  label: string
  url: string
}

/**
 * The retained context of one session: the operator's description of it, its
 * own work item link, and the agent conversation that ran in it. Exists while
 * any of the three is set, and for 30 days after the session closes.
 */
export interface SessionRecord extends SessionSnapshot {
  description: string | null
  link: WorkItemRef | null
  agent: AgentConversation | null
  /** What the agent made, oldest first; absent on a record from before outputs were read. */
  outputs?: AgentOutput[]
  updatedAt: string
  closedAt?: string
}

/** A record as a surface reads it: with whether its conversation can be brought back now. */
export interface SessionRecordListing extends SessionRecord {
  resumable: boolean
}
