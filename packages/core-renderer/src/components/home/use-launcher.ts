import { useState } from 'react'
import { useExtensionRegistry } from '../../extensions/registry'
import { promptBranch } from '../../../../core-shared/src/home/branch-name'
import { whenProblem, type WhenValue } from './WhenChoices'
import { agentLabel, useAgentChoices } from './agent-choices'
import { startGlobalPrompt, startScratchSession } from '../../terminal/start-session'
import { recordUse } from '../../usage/record'
import { rememberRunAs, saveSchedule, startingFields } from './start-work-edit'
import {
  globalStartFailure,
  isAgentRun,
  openWorkspaceTerminal,
  startWork,
  useRunAsOptions,
  useStartWorkStore,
  type RunAs,
  type WorkRequest,
} from './start-work'
import {
  GLOBAL_CHOICE,
  NO_GIT,
  defaultRowIndex,
  useAgentBranchName,
  useChosenRepo,
  useMyTicketList,
  useRepoGit,
  useRows,
  type LauncherMode,
  type LauncherRow,
} from './start-work-model'
import type { Workspace } from '../../../../core-shared/src/types/index'

/** The choices a chip opens inside the launcher, one at a time. */
export type SetupPanel = 'workspace' | 'agent' | 'when'

/** What the person has typed, picked and been told so far. */
function useLauncherFields() {
  const { prefill, editing, repeat } = useStartWorkStore.getState()
  const [start] = useState(() => {
    const fields = startingFields(prefill, editing)
    // Home's "New scheduled run" opens on a repeating prompt.
    if (!repeat) return fields
    return { ...fields, when: { ...fields.when, when: 'repeat' as const } }
  })
  const [mode, setMode] = useState<LauncherMode>('start')
  const [query, setQuery] = useState(start.query)
  const [runAs, setRunAs] = useState<RunAs>(start.runAs)
  const [agentId, setAgentId] = useState<string | null>(start.agentId)
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [pickedRepoId, setPickedRepoId] = useState<string | null>(start.pickedRepoId)
  // An edit and a new scheduled run open with the When choices shown.
  const [panel, setPanel] = useState<SetupPanel | null>(editing !== null || repeat ? 'when' : null)
  const [error, setError] = useState<string | null>(null)
  const [when, setWhen] = useState<WhenValue>(start.when)
  const [useRepoFolder, setUseRepoFolder] = useState(start.useRepoFolder)
  const [typedBranch, setTypedBranch] = useState<string | null>(start.branch)
  const [editingBranch, setEditingBranch] = useState(false)
  return {
    ...{ mode, query, runAs, agentId, selectedIndex, pickedRepoId, panel, error },
    ...{ setMode, setQuery, setRunAs, setAgentId, setSelectedIndex, setPickedRepoId },
    ...{ setPanel, setError, when, setWhen, useRepoFolder, setUseRepoFolder },
    ...{ typedBranch, setTypedBranch, editingBranch, setEditingBranch },
  }
}

type Fields = ReturnType<typeof useLauncherFields>

const clampIndex = (rows: LauncherRow[], chosen: number | null): number =>
  Math.min(chosen ?? defaultRowIndex(rows), rows.length - 1)

/** What decides the workspace: only a ticket row names one. */
const guessKeyOf = (row: LauncherRow | undefined): string =>
  row?.kind === 'ticket' ? row.issue.key : 'none'

/** The row the workspace follows. A branch row lies past the guess list, which has no branches,
 * so it keeps the guess of the row before it: a branch belongs to the workspace already shown. */
function useWorkspaceGuess(
  guessRows: LauncherRow[],
  index: number | null
): LauncherRow | undefined {
  const [last, setLast] = useState<LauncherRow | undefined>(undefined)
  if (index !== null && index >= guessRows.length) return last
  const guess = guessRows[clampIndex(guessRows, index)]
  if (guessKeyOf(guess) !== guessKeyOf(last)) setLast(guess)
  return guess
}

/** The lists, the selected row and the workspace, which depend on one another in that order. */
function useLauncherData(fields: Fields, promptOnly: boolean) {
  const { mode, query, selectedIndex, pickedRepoId } = fields
  const { issues, loading: ticketsLoading } = useMyTicketList()
  const guessRows = useRows({ query, issues, git: NO_GIT }).rows
  const guess = useWorkspaceGuess(guessRows, promptOnly ? 0 : selectedIndex)
  // No workspace belongs to a typed prompt only.
  const keepsGlobal = mode === 'start' && (promptOnly || guess?.kind === 'prompt')
  const picked = pickedRepoId === GLOBAL_CHOICE && !keepsGlobal ? null : pickedRepoId
  const { workspace: repo, reason: repoReason, global } = useChosenRepo(guess, picked)
  const git = useRepoGit(repo)
  const { groups, rows } = useRows({ query, issues, git })
  const index = clampIndex(rows, selectedIndex)
  const selected = rows[index] as LauncherRow | undefined
  return { repo, repoReason, global, git, groups, rows, selected, index, ticketsLoading, issues }
}

/** The ways to run it: a global run has no workspace, so only the agent tab and Claude in a terminal. */
function useRunAs(fields: Fields, global: boolean) {
  const choices = useAgentChoices()
  const agentName = agentLabel(choices, fields.agentId)
  const all = useRunAsOptions(agentName)
  const runAsOptions = global ? all.filter((o) => isAgentRun(o.value)) : all
  const allowed = runAsOptions.some((o) => o.value === fields.runAs)
  return { choices, agentName, runAsOptions, runAs: allowed ? fields.runAs : 'agent' }
}

/** The branch the launcher shows, and passes on when Start is pressed: the person's own, else the
 * agent's once it arrived, else the plain name. Null when the run uses no branch of its own. */
function shownBranchOf(ownBranch: boolean, names: Array<string | null>): string | null {
  return ownBranch ? (names.find((name) => name !== null) ?? null) : null
}

/** The branch the receipt shows, and whether the agent is still naming it. */
function useShownBranch(text: string, ownBranch: boolean, typedBranch: string | null) {
  const named = useAgentBranchName(text, ownBranch)
  return {
    shownBranch: shownBranchOf(ownBranch, [typedBranch, named.branch, promptBranch(text)]),
    naming: named.naming && typedBranch === null,
  }
}

/** Everything the launcher draws and the actions read, worked out from the fields. */
function useLauncherView(fields: Fields) {
  const editing = useStartWorkStore((s) => s.editing)
  const scheduling = useStartWorkStore((s) => s.repeat)
  const promptOnly = editing !== null || scheduling
  const data = useLauncherData(fields, promptOnly)
  const { choices, agentName, runAsOptions, runAs } = useRunAs(fields, data.global)
  const { mode, query, agentId, useRepoFolder } = fields
  const isPrompt = mode === 'start' && (promptOnly || data.selected?.kind === 'prompt')
  const when = isPrompt ? fields.when : { ...fields.when, when: 'now' as const }
  // A prompt run by an agent gets a branch of its own unless the person chose the repo folder.
  const ownBranch = isPrompt && isAgentRun(runAs) && !useRepoFolder && !data.global
  const text = query.trim()
  const { shownBranch, naming } = useShownBranch(text, ownBranch, fields.typedBranch)
  const hasTarget = isPrompt ? text !== '' : data.selected !== undefined
  const view = {
    ...{ mode, query, runAs, agentId, agentName, choices, runAsOptions, ...data },
    ...{ panel: fields.panel, error: fields.error, when, useRepoFolder, isPrompt, ownBranch },
    ...{ shownBranch, naming, editing, promptOnly, hasTarget, editingBranch: fields.editingBranch },
    repoPicked: fields.pickedRepoId !== null,
  }
  return view
}

export type LauncherView = ReturnType<typeof useLauncherView>

export function useLauncher(onClose: () => void) {
  const fields = useLauncherFields()
  const view = useLauncherView(fields)
  return { view, actions: launcherActions({ fields, view, onClose }), selectedIndex: view.index }
}

export type Launcher = ReturnType<typeof useLauncher>

interface ActionsInput {
  fields: Fields
  view: LauncherView
  onClose: () => void
}

function launcherActions({ fields, view, onClose }: ActionsInput) {
  const fresh = (): void => (fields.setSelectedIndex(null), fields.setError(null))
  return {
    setMode: (next: LauncherMode) => {
      fields.setMode(fields.mode === next ? 'start' : next)
      fields.setPanel(null)
      fields.setError(null)
    },
    typeQuery: (next: string) => (fields.setQuery(next), fresh()),
    setRunAs: fields.setRunAs,
    setAgentId: fields.setAgentId,
    setWhen: fields.setWhen,
    setUseRepoFolder: fields.setUseRepoFolder,
    select: fields.setSelectedIndex,
    pickRepo: (id: string) => {
      // An edited run keeps its branch only while it stays in the same workspace.
      if (view.editing !== null && view.repo?.id !== id) fields.setTypedBranch(null)
      fields.setPickedRepoId(id)
      fields.setPanel(null)
    },
    togglePanel: (panel: SetupPanel) => fields.setPanel(fields.panel === panel ? null : panel),
    setBranchName: (name: string) => fields.setTypedBranch(name.trim() === '' ? null : name),
    toggleBranchEdit: () => fields.setEditingBranch(!fields.editingBranch),
    start: () => submit({ view, onClose, setError: fields.setError }),
    cancel: onClose,
    dismiss: () => (fields.panel === null ? onClose() : fields.setPanel(null)),
  }
}

interface SubmitInput {
  view: LauncherView
  onClose: () => void
  setError: (message: string | null) => void
}

function requestFor(view: LauncherView, repo: Workspace): WorkRequest | null {
  const { selected, runAs, agentId, query, isPrompt, ownBranch, shownBranch } = view
  const common = { workspace: repo, runAs, ...(agentId === null ? {} : { agentId }) }
  if (isPrompt) {
    if (query.trim() === '') return null
    const branch = shownBranch === null ? {} : { branch: shownBranch }
    return { kind: 'prompt', text: query, newWorktree: ownBranch, ...branch, ...common }
  }
  if (selected?.kind === 'ticket') return { kind: 'ticket', issue: selected.issue, ...common }
  if (selected?.kind === 'branch') return { kind: 'branch', branch: selected.name, ...common }
  return null
}

/** Starts or saves the choice: null when done, the reason when not, undefined when nothing was chosen. */
async function launch(view: LauncherView): Promise<string | null | undefined> {
  if (!view.hasTarget) return undefined
  if (view.when.when !== 'now') return saveSchedule({ ...view, agentBranch: view.shownBranch })
  if (view.global) return startGlobal(view)
  const request = view.repo === null ? null : requestFor(view, view.repo)
  return request === null ? undefined : startWork(request)
}

async function startGlobal({ query, runAs, agentId }: LauncherView): Promise<string | null> {
  const text = query.trim()
  const agent = agentId === null ? {} : { agentId }
  const sessionId = await startGlobalPrompt({ text, runAs, ...agent })
  return sessionId === null ? globalStartFailure(text, runAs) : null
}

async function submit({ view, onClose, setError }: SubmitInput): Promise<void> {
  if (view.mode === 'scratch') {
    onClose()
    return void startScratchSession()
  }
  if (view.mode === 'terminal') return startTerminal(view, onClose, setError)
  if (view.repo === null && !view.global) return setError('Add a workspace in the sidebar first.')
  const problem = scheduleProblem(view)
  if (problem !== null) return setError(problem)
  const message = await launch(view)
  if (message === undefined) return
  if (message === null) {
    recordStart(view)
    onClose()
  } else setError(message)
}

const SCHEDULE_FEATURE = 'core.start-work.schedule'
const SCHEDULE_DECLARATION = {
  label: 'Schedule a prompt',
  kind: 'control' as const,
  source: 'core',
}

/** Counts the start or the save, and remembers how a new one ran for the next open. */
function recordStart(view: LauncherView): void {
  if (view.editing === null) rememberRunAs(view.runAs)
  recordUse(view.when.when === 'now' ? 'core.start-work.launch' : SCHEDULE_FEATURE, 'click', {
    declare: view.when.when === 'now' ? undefined : SCHEDULE_DECLARATION,
  })
}

async function startTerminal(
  view: LauncherView,
  onClose: () => void,
  setError: (message: string | null) => void
): Promise<void> {
  if (view.repo === null) return setError('Add a workspace in the sidebar first.')
  const message = await openWorkspaceTerminal(view.repo)
  if (message === null) onClose()
  else setError(message)
}

type ScheduleView = Pick<LauncherView, 'isPrompt' | 'runAs' | 'when'>

/** An extension's run makes a new thing each time (a Foundry order), so it cannot repeat. */
export function repeatRefusal(view: ScheduleView): string | null {
  const option = useExtensionRegistry.getState().startWorkOptions.get(view.runAs)
  return option !== undefined && view.isPrompt && view.when.when === 'repeat'
    ? `${option.label} cannot repeat. Pick Once or Now.`
    : null
}

/** What stops this prompt being started or saved as chosen; null when nothing does. */
export const scheduleProblem = (view: ScheduleView): string | null =>
  view.isPrompt ? (repeatRefusal(view) ?? whenProblem(view.when)) : null
