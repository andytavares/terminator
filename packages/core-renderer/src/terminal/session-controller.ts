import { useSessionStore, type NewSessionRequest } from '../stores/session.store'
import { useSettingsStore } from '../stores/settings.store'
import { useWorkspaceStore } from '../stores/workspace.store'
import { TerminalInstance } from '../components/terminal/TerminalSession'
import { dispatchNotification } from '../lib/notifications'
import { latestLineOf } from '../sidebar/screen'
import { isFocusReport, isNavigationKey } from '../../../core-shared/src/agent-sessions/ask'
import { parseChoicePrompt, samePrompt, sameShownPrompt } from '../sidebar/choice-prompt'
import { forgetActivity, recordActivity } from '../home/activity-history'
import type { ChoicePrompt, PaneSplitDirection } from '../../../core-shared/src/types/index'

// The single owner of "a live terminal tab": composes the store record, the
// xterm instance, and the busy/bell/idle wiring. TerminalInstance is a pure
// view object that emits activity events; only this module translates them
// into store state and notifications.

const lastBellAlertAt = new Map<string, number>()

/** Returns whether the session's bell may alert now; a terminal that keeps ringing alerts once per
 * interval of the settings. */
function claimBellAlert(sessionId: string): boolean {
  const { bellIntervalSeconds } = useSettingsStore.getState().resolveSettings().notifications
  const at = Date.now()
  const last = lastBellAlertAt.get(sessionId)
  if (last !== undefined && at - last < bellIntervalSeconds * 1000) return false
  lastBellAlertAt.set(sessionId, at)
  return true
}

function handleBell(sessionId: string): void {
  const sessionStore = useSessionStore.getState()
  const session = sessionStore.sessions.get(sessionId)
  if (!session) return
  const isActiveSession = sessionStore.getActiveSessionForProject(session.projectId) === sessionId
  const isActiveProject = useWorkspaceStore.getState().activeProjectId === session.projectId
  if (isActiveSession && isActiveProject) return
  sessionStore.incrementBellCount(sessionId)
  if (!claimBellAlert(sessionId)) return
  dispatchNotification({
    type: 'info',
    title: 'Terminator',
    message: `${session.tabTitle} needs attention`,
    key: 'terminalBell',
    destination: { kind: 'session', sessionId },
  })
}

/**
 * onBusy fires on every PTY output chunk, so the activity stamp is throttled
 * here rather than in the store — the store stays a plain reducer with no
 * timing logic of its own.
 */
const ACTIVITY_STAMP_INTERVAL_MS = 1000
const lastStampedAt = new Map<string, number>()

// The needs-you read (latestLine/choicePrompt) settles at IDLE_DEBOUNCE_MS so
// detection stays fast; the state icon itself waits this much longer so a
// brief pause in output (total 1500 + 3500 = 5s quiet) doesn't flip it to
// Idle and back.
const WORKING_HOLD_MS = 3500
const pendingIdle = new Map<string, ReturnType<typeof setTimeout>>()

function clearPendingIdle(sessionId: string): void {
  const timer = pendingIdle.get(sessionId)
  if (timer !== undefined) {
    clearTimeout(timer)
    pendingIdle.delete(sessionId)
  }
}

/** A disposed terminal's throttle and pending idle, which nothing will read again. */
function forgetTerminal(sessionId: string): void {
  clearPendingIdle(sessionId)
  promptMissedSince.delete(sessionId)
  lastStampedAt.delete(sessionId)
  lastBellAlertAt.delete(sessionId)
  forgetActivity(sessionId)
}

/** Returns whether it stamped, so a caller can do its own throttled work on the same beat. */
function stampActivity(sessionId: string, force = false): boolean {
  const at = Date.now()
  const last = lastStampedAt.get(sessionId)
  if (!force && last !== undefined && at - last < ACTIVITY_STAMP_INTERVAL_MS) return false
  lastStampedAt.set(sessionId, at)
  useSessionStore.getState().stampActivity(sessionId, at)
  recordActivity(sessionId, at)
  return true
}

function choicePromptOf(sessionId: string): ChoicePrompt | null {
  return useSessionStore.getState().sessions.get(sessionId)?.choicePrompt ?? null
}

/**
 * Runs a store write, then tells main when it changed the session's choice
 * prompt, so the phone can open on the ask. Only a change is sent: the screen
 * is read on every settle and once a second while output streams.
 */
function reportingChoicePrompt(sessionId: string, write: () => void): void {
  const before = choicePromptOf(sessionId)
  write()
  const after = choicePromptOf(sessionId)
  if (!sameShownPrompt(before, after))
    window.electronAPI.terminal.reportChoicePrompt(sessionId, after)
}

// A redraw can hide a prompt for a frame or two; a prompt answered where this terminal's keys never
// saw it (another app, an extension's write) stays hidden while the agent works on.
const PROMPT_MISS_LIMIT_MS = 3000
const promptMissedSince = new Map<string, number>()

/** What a busy read leaves on screen: the prompt it read, else the shown one until it has been
 * missing too long. Busy output never raises a prompt, so an answer's echo can't; idle does. */
function busyPrompt(sessionId: string, shown: ChoicePrompt | null, read: ChoicePrompt | null) {
  if (shown === null || samePrompt(shown, read)) {
    promptMissedSince.delete(sessionId)
    return shown === null ? null : read
  }
  const since = promptMissedSince.get(sessionId) ?? Date.now()
  promptMissedSince.set(sessionId, since)
  return Date.now() - since >= PROMPT_MISS_LIMIT_MS ? null : shown
}

function onBusy(sessionId: string, instance: TerminalInstance): void {
  clearPendingIdle(sessionId)
  const stamped = stampActivity(sessionId)
  const store = useSessionStore.getState()
  store.setSessionBusy(sessionId)
  // The screen is read on the activity stamp's once-a-second beat, never per chunk. A shown prompt
  // a redraw hides is held by busyPrompt until it has been missing for PROMPT_MISS_LIMIT_MS.
  if (stamped) {
    const shown = store.sessions.get(sessionId)?.choicePrompt ?? null
    const rows = instance.readVisibleRows()
    const read = parseChoicePrompt(rows)
    reportingChoicePrompt(sessionId, () =>
      store.setSessionScreen(sessionId, {
        latestLine: latestLineOf(rows, instance.cursorRow()),
        choicePrompt: busyPrompt(sessionId, shown, read),
      })
    )
  }
}

function onInput(sessionId: string, data: string): void {
  if (isFocusReport(data) || isNavigationKey(data)) return
  reportingChoicePrompt(sessionId, () => useSessionStore.getState().clearInferredAsk(sessionId))
}

function onIdle(sessionId: string, instance: TerminalInstance): void {
  // Unthrottled: idle is the end of a burst, and its timestamp is the one
  // that decides how stale the session looks from here on.
  stampActivity(sessionId, true)
  promptMissedSince.delete(sessionId)
  // Read once per burst, when the screen has stopped moving, rather than
  // per output chunk across every live terminal. Needs-you detection must
  // not wait for the working-hold below.
  const rows = instance.readVisibleRows()
  reportingChoicePrompt(sessionId, () =>
    useSessionStore.getState().setSessionScreen(sessionId, {
      latestLine: latestLineOf(rows, instance.cursorRow()),
      choicePrompt: parseChoicePrompt(rows),
    })
  )
  clearPendingIdle(sessionId)
  pendingIdle.set(
    sessionId,
    setTimeout(() => {
      pendingIdle.delete(sessionId)
      useSessionStore.getState().setSessionIdle(sessionId)
    }, WORKING_HOLD_MS)
  )
}

function buildInstance(sessionId: string, scrollbackLimit: number): TerminalInstance {
  const instance: TerminalInstance = new TerminalInstance(sessionId, scrollbackLimit, {
    onBell: () => handleBell(sessionId),
    onBusy: () => onBusy(sessionId, instance),
    onInput: (data) => onInput(sessionId, data),
    onIdle: () => onIdle(sessionId, instance),
    onDispose: () => forgetTerminal(sessionId),
  })
  return instance
}

/**
 * Says why a terminal never opened.
 *
 * As an error, which the notification system always delivers as a toast
 * whatever the operator's settings say — the alternative here is a click that
 * does nothing at all, which is not an improvement on a tab that dies.
 */
function reportStartFailure(error: unknown): void {
  dispatchNotification({
    type: 'error',
    title: 'Could not open a terminal',
    message: error instanceof Error ? error.message : String(error),
    key: 'terminalStartFailed',
    destination: { kind: 'home' },
  })
}

export async function createTerminalSession(request: NewSessionRequest): Promise<string> {
  const store = useSessionStore.getState()
  let sessionId: string
  try {
    sessionId = await store.createSession(request)
  } catch (error) {
    reportStartFailure(error)
    throw error
  }
  const instance = buildInstance(sessionId, request.scrollbackLimit)
  // Store the instance first, then activate — TerminalPane's effect fires after
  // both updates land so getTerminalInstance() is guaranteed to return the instance.
  store.setTerminalInstance(sessionId, instance)
  if (request.background === true) return sessionId
  store.setActiveSessionForProject(request.projectId, sessionId)
  store.requestFocus(sessionId)
  return sessionId
}

/**
 * Takes over a terminal the main process already spawned.
 *
 * A supervised agent's terminal is created there, because that is where the
 * session is started from. The store record alone is not a tab you can see:
 * without an xterm instance nothing ever mounts, and the operator opens the
 * project to find it empty — which is the invisible agent this runtime exists
 * to have got rid of.
 */
export function adoptTerminalSession(adopted: {
  sessionId: string
  projectId: string
  tabTitle: string
  scrollbackLimit: number
  surface?: 'terminal' | 'agent'
  cwd?: string
  hidden?: boolean
}): void {
  const store = useSessionStore.getState()
  if (store.sessions.has(adopted.sessionId)) return
  store.adoptSession(adopted)
  // An agent tab draws its transcript, not a terminal.
  if (adopted.surface === 'agent') return
  // `adoptSession` shows it when the project has nothing selected and keeps an
  // existing selection, so a supervised run starting in the background does not
  // take the operator away from the terminal they are reading.
  store.setTerminalInstance(
    adopted.sessionId,
    buildInstance(adopted.sessionId, adopted.scrollbackLimit)
  )
}

/** Where a new terminal opens, and how much of its output it keeps. */
export interface TerminalPlace {
  cwd: string
  scrollbackLimit: number
}

export async function splitTerminalSession(
  projectId: string,
  direction: PaneSplitDirection,
  { cwd, scrollbackLimit }: TerminalPlace
): Promise<void> {
  const store = useSessionStore.getState()
  const focusedId =
    store.getFocusedSession(projectId) ?? store.getActiveSessionForProject(projectId)
  if (!focusedId) return

  // Pin split panes to the root session (one level of nesting max).
  const focusedSession = store.sessions.get(focusedId)
  const parentSessionId = focusedSession?.parentSessionId ?? focusedId

  // Rejects to the caller rather than reporting here: the split shortcut has
  // its own notification key, and two toasts for one failure is noise.
  const sessionId = await store.createSession({
    projectId,
    type: 'human',
    title: '',
    cwd,
    scrollbackLimit,
    parentSessionId,
  })
  const instance = buildInstance(sessionId, scrollbackLimit)
  store.setTerminalInstance(sessionId, instance)
  store.activateSplit(projectId, { targetId: focusedId, newId: sessionId, direction })
}

/**
 * Answers a session's numbered prompt as if its number were typed.
 *
 * The screen is read again first: the prompt the button was drawn from may
 * have been answered in the terminal, or replaced, since. Only the same options
 * on screen now get the keypress; otherwise nothing is sent and the buttons go.
 * A bare digit answers a Claude Code select prompt (verified live on 2.1.273).
 */
export function answerChoice(sessionId: string, number: number): boolean {
  const store = useSessionStore.getState()
  const session = store.sessions.get(sessionId)
  const instance = store.getTerminalInstance(sessionId)
  // An agent tab asks through the protocol; there is no screen to read.
  if (session === undefined || instance === undefined || session.surface === 'agent') return false
  const onScreen = parseChoicePrompt(instance.readVisibleRows())
  const offered = onScreen?.options.some((o) => o.number === number) === true
  if (!samePrompt(session.choicePrompt ?? null, onScreen) || !offered) {
    reportingChoicePrompt(sessionId, () =>
      store.setSessionScreen(sessionId, {
        latestLine: session.latestLine ?? '',
        choicePrompt: null,
      })
    )
    return false
  }
  window.electronAPI.terminal.input(sessionId, String(number))
  // Sent past the terminal's own keyboard, so onInput never sees it.
  reportingChoicePrompt(sessionId, () => store.clearInferredAsk(sessionId))
  return true
}
