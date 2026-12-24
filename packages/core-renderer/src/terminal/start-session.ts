import { useWorkspaceStore } from '../stores/workspace.store'
import { useSessionStore } from '../stores/session.store'
import { useSessionRecordsStore } from '../stores/session-records.store'
import { useSettingsStore } from '../stores/settings.store'
import { useExtensionRegistry } from '../extensions/registry'
import { createTerminalSession } from './session-controller'
import { revealSession } from './navigate-to-session'
import { planResume, type ResumePlan } from '../sidebar/resume'
import { promptAgentTab, startAgentTab } from './agent-tab'
import type { SessionFacts } from '../sidebar/session-facts'
import { singleQuoted } from './typed-input'
import { MAX_TYPED_LINE_BYTES } from '../quick-actions/custom-actions'
import { SCRATCH_PROJECT_ID } from '../../../core-shared/src/types/index'
import type { UnattendedLaunch } from '../../../core-shared/src/schemas/schedules.schema'

// Starting work from Home. The sidebar starts a terminal by selecting the
// branch it belongs to; Home has no selection, so it names the branch instead.

/** Where a branch's work happens, or null when the branch has gone. */
export function branchPlace(projectId: string): { cwd: string; scrollbackLimit: number } | null {
  const { workspaces, projectsByWorkspaceId } = useWorkspaceStore.getState()
  const project = [...projectsByWorkspaceId.values()].flat().find((p) => p.id === projectId)
  if (project === undefined) return null
  const workspace = workspaces.find((w) => w.id === project.workspaceId)
  const { scrollbackLimit } = useSettingsStore
    .getState()
    .resolveSettings(project.workspaceId).terminal
  return { cwd: project.worktreePath ?? workspace?.folderPath ?? '~', scrollbackLimit }
}

/**
 * Opens a terminal on a branch and shows it; `background` opens it without showing it.
 *
 * The working directory is the branch's own checkout when it has one — a
 * worktree — and otherwise the repo's folder, the same rule the rest of the app
 * resolves a terminal's cwd by. Returns the new session's id, or null when none opened.
 */
export async function startSessionInBranch(
  projectId: string,
  initialCommand?: string,
  background = false
): Promise<string | null> {
  const place = branchPlace(projectId)
  if (place === null) return null
  const { cwd, scrollbackLimit } = place
  try {
    const sessionId = await createTerminalSession({
      projectId,
      type: 'human',
      title: '',
      cwd,
      scrollbackLimit,
      ...(initialCommand === undefined ? {} : { initialCommand }),
      ...(background ? { background } : {}),
    })
    if (!background) revealSession(sessionId)
    return sessionId
  } catch {
    // The controller has already said why; Home stays where it is.
    return null
  }
}

export interface AgentInBranch {
  projectId: string
  title: string
  /** What the agent is first told; none starts it with nothing. */
  prompt: string | null
  /** Absent: the default agent. */
  agentId?: string
  /** A scheduled run's files; absent for work a person started. */
  unattended?: UnattendedLaunch
}

/** Starts an agent as a tab on a branch, tells it the prompt and shows it, unless it is a scheduled
 * run, which never takes the screen. Null when none started. */
export async function startAgentInBranch(request: AgentInBranch): Promise<string | null> {
  const place = branchPlace(request.projectId)
  if (place === null) return null
  const started = await startAgentTab({
    cwd: place.cwd,
    projectId: request.projectId,
    title: request.title,
    agentId: request.agentId,
    ...(request.unattended === undefined ? {} : unattendedAgentStart(request.unattended)),
  })
  if (started === null) return null
  if (request.prompt !== null) promptAgentTab(started.sessionId, request.prompt)
  if (request.unattended === undefined) revealSession(started.sessionId)
  return started.sessionId
}

/** "Scratch", then "Scratch 2" and so on: the first name no open scratch terminal has. */
function freeScratchTitle(): string {
  const taken = new Set(
    useSessionStore
      .getState()
      .getScratchSessions()
      .map((s) => s.tabTitle)
  )
  for (let number = 1; ; number++) {
    const title = number === 1 ? 'Scratch' : `Scratch ${number}`
    if (!taken.has(title)) return title
  }
}

/** Opens a scratch terminal in the home folder, leaves Home for it and focuses it. Returns the new
 * session's id, or null when none opened. */
export async function startScratchSession(): Promise<string | null> {
  const workspaces = useWorkspaceStore.getState()
  const { scrollbackLimit } = useSettingsStore
    .getState()
    .resolveSettings(workspaces.activeWorkspaceId ?? null).terminal
  try {
    const sessionId = await createTerminalSession({
      projectId: SCRATCH_PROJECT_ID,
      type: 'human',
      title: freeScratchTitle(),
      cwd: '~',
      scrollbackLimit,
    })
    workspaces.setScratchActive(true)
    useExtensionRegistry.getState().setActiveGlobalTab(null)
    revealSession(sessionId)
    return sessionId
  } catch {
    // The controller has already said why; Home stays where it is.
    return null
  }
}

/** The flags a scheduled run's `claude` starts with, so it needs nobody (ADR 144). */
const unattendedFlags = ({ settingsPath, systemPromptPath }: UnattendedLaunch): string =>
  `--settings ${singleQuoted(settingsPath)} --append-system-prompt-file ${singleQuoted(systemPromptPath)} `

/** `claude '<prompt>'`, or plain `claude` for none; null when the line would be too long to type. */
export function agentCommand(prompt: string | null, unattended?: UnattendedLaunch): string | null {
  if (prompt === null) return 'claude'
  const flags = unattended === undefined ? '' : unattendedFlags(unattended)
  const command = `claude ${flags}${singleQuoted(prompt.replace(/\s+/g, ' ').trim())}`
  return new TextEncoder().encode(command).length > MAX_TYPED_LINE_BYTES ? null : command
}

/** What an agent tab of a scheduled run starts with. The Claude adapter takes its start mode only
 * from the operator's own settings, never from the settings file in the meta, so `mode` asks for
 * auto itself. */
const unattendedAgentStart = ({ settingsPath, systemPrompt }: UnattendedLaunch) => ({
  mode: 'auto',
  hidden: true,
  agentMeta: {
    systemPrompt: { append: systemPrompt },
    claudeCode: { options: { settings: settingsPath } },
  },
})

export interface GlobalPrompt {
  text: string
  /** 'agent' or 'claude-terminal': a global scheduled run has no workspace for the others. */
  runAs: string
  /** Absent: the default agent. */
  agentId?: string
  /** A scheduled run's files; absent for a prompt a person started. */
  unattended?: UnattendedLaunch
}

/** The session a global prompt runs in, in the home folder under Scratch; null when none opened. */
async function openGlobalSession(prompt: GlobalPrompt): Promise<string | null> {
  const { text, runAs, agentId, unattended } = prompt
  const cwd = '~'
  if (runAs === 'agent') {
    const started = await startAgentTab({
      cwd,
      projectId: SCRATCH_PROJECT_ID,
      title: 'Agent',
      agentId,
      ...(unattended === undefined ? {} : unattendedAgentStart(unattended)),
    })
    if (started !== null) promptAgentTab(started.sessionId, text)
    return started?.sessionId ?? null
  }
  const initialCommand = agentCommand(text, unattended)
  if (initialCommand === null) return null
  const { scrollbackLimit } = useSettingsStore
    .getState()
    .resolveSettings(useWorkspaceStore.getState().activeWorkspaceId ?? null).terminal
  const opened = { projectId: SCRATCH_PROJECT_ID, type: 'human' as const, title: '', cwd }
  const background = unattended === undefined ? {} : { background: true }
  return createTerminalSession({ ...opened, scrollbackLimit, initialCommand, ...background }).catch(
    () => null
  )
}

/** Starts a prompt that belongs to no workspace and shows it in Scratch, unless it is a scheduled
 * run, which stays in the background. Null when none started. */
export async function startGlobalPrompt(prompt: GlobalPrompt): Promise<string | null> {
  const sessionId = await openGlobalSession(prompt)
  if (sessionId === null || prompt.unattended !== undefined) return sessionId
  useWorkspaceStore.getState().setScratchActive(true)
  useExtensionRegistry.getState().setActiveGlobalTab(null)
  revealSession(sessionId)
  return sessionId
}

/**
 * Bring a stopped conversation back in a terminal of its own.
 *
 * The order matters: open the terminal first, because if it will not open
 * there is nothing to move context onto and the old session must be left
 * exactly as it was. Then move the context, and only then close the terminal
 * the conversation used to have — the operator chose one terminal per
 * conversation, not a graveyard of exited tabs (ADR 055).
 */
export async function resumeSession(facts: SessionFacts): Promise<void> {
  const plan = planResume(facts)
  if (plan === null) return

  const sessionId = await reopenConversation(plan, facts)
  if (sessionId === null) return

  const snapshot = { ...facts.snapshot, sessionId }
  await useSessionRecordsStore.getState().transfer(plan.fromSessionId, snapshot)

  // An agent tab resumes under its own id, so the tab to close is the one just opened.
  const previous = useSessionStore.getState().sessions.get(plan.fromSessionId)
  if (previous !== undefined && sessionId !== plan.fromSessionId) {
    await useSessionStore.getState().closeSession(plan.fromSessionId)
  }

  revealSession(sessionId)
}

/** The new session that carries the conversation on, or null when none opened. */
async function reopenConversation(plan: ResumePlan, facts: SessionFacts): Promise<string | null> {
  if (plan.transport === 'acp') {
    const started = await startAgentTab({
      agentId: plan.agentId,
      cwd: plan.cwd,
      resume: plan.conversationId,
      additionalDirectories: plan.additionalDirectories,
      projectId: plan.projectId,
      title: facts.snapshot.tabTitle,
    })
    return started?.sessionId ?? null
  }
  const { scrollbackLimit } = useSettingsStore
    .getState()
    .resolveSettings(useWorkspaceStore.getState().activeWorkspaceId ?? null).terminal
  try {
    return await createTerminalSession({
      projectId: plan.projectId,
      type: 'human',
      title: '',
      cwd: plan.cwd,
      scrollbackLimit,
      parentSessionId: undefined,
      initialCommand: plan.command ?? undefined,
    })
  } catch {
    // The controller has already said why. Nothing has moved.
    return null
  }
}
