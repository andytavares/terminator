import { plural } from '@terminator/extension-sdk/plain'
import React, { useCallback, useEffect, useState } from 'react'
import { LoaderCircle, Lock, RefreshCw, Trash2 } from 'lucide-react'
import {
  Button,
  Checkbox,
  Chip,
  DataTable,
  Dialog,
  EmptyState,
  IconButton,
  RelativeTime,
  SegmentedControl,
  type DataTableColumn,
  type DataTableGroup,
} from '@terminator/extension-ui'
import { recordUsage } from '@terminator/extension-sdk/renderer'
import { gitAPI } from '../../api/git'
import type { LocalInventoryRow } from '../../git/local-inventory'
import type { RemoveItem, RemoveResult } from '../../git/remove-local'
import type { CleanupReport } from '../../ipc/worktrees.ipc'
import {
  changeCount,
  worktreeStatus,
  worktreeVerdict,
  type SessionInfo,
  type ViewRow,
} from './worktree-status'
import './worktrees.css'

/** One workspace's repository, or every workspace the app knows. */
export type WorktreeManagerProps = { repoRoot: string | null } | { allWorkspaces: true }

interface Workspace {
  name: string
  repoRoot: string
}

interface WorktreeGroup {
  workspace: Workspace
  rows: ViewRow[]
}

/** What the last cleanup did; null before any run changed something. */
type ReportState = CleanupReport | null

interface LoadedGroup {
  group: WorktreeGroup
  report: ReportState
}

/** How the last removal ended: the count git removed and the rows it kept. */
interface RemovalNote {
  removed: number
  kept: RemoveResult[]
}

interface Selection {
  selected: ReadonlySet<string>
  toggle: (key: string, checked: boolean) => void
  clear: () => void
}

interface RemovalState {
  removing: ViewRow[] | null
  note: RemovalNote | null
  open: (rows: ViewRow[]) => void
  close: () => void
  onRemoved: (results: RemoveResult[]) => void
}

interface GroupsState {
  groups: WorktreeGroup[]
  report: ReportState
  setReport: (report: ReportState) => void
  /** Reloads the groups of `repoRoots`, or every group without it; `runRules: false` skips the
   *  cleanup rules, as after a cleanup that just ran them. */
  reload: (repoRoots?: string[], options?: ReloadOptions) => Promise<void>
}

interface ReloadOptions {
  runRules: boolean
}

/** A running "Clean up now": the workspace count and, per finished workspace, the count it removed. */
interface CleanupProgress {
  total: number
  removed: Readonly<Record<string, number>>
}

interface CleanupState {
  progress: CleanupProgress | null
  run: (repoRoots: string[]) => void
}

/** The workspaces whose rows are hidden; kept while the view is open. */
interface Folding {
  folded: ReadonlySet<string>
  toggle: (repoRoot: string) => void
  setAll: (repoRoots: string[]) => void
}

/** The verdict the table shows, or every row. */
type VerdictFilter = 'all' | 'Safe to remove' | 'Has changes' | 'In use'

const VERDICT_FILTERS = ['Safe to remove', 'Has changes', 'In use'] as const

const rowKey = (row: ViewRow): string =>
  `${row.repoRoot}\n${row.branch ?? `detached:${row.worktreePath}`}`

const rowName = (row: ViewRow): string => row.branch ?? '(detached)'

/** main, the current checkout and an open terminal block a row's removal. */
function isBlockedRow(row: ViewRow): boolean {
  return row.isMain || row.isCurrent || row.session !== null
}

const hasVerdict = (row: ViewRow, verdict: string): boolean =>
  worktreeVerdict(row)?.text === verdict

const isSafeRow = (row: ViewRow): boolean => hasVerdict(row, 'Safe to remove')

function relativePath(repoRoot: string, path: string): string {
  return path.startsWith(`${repoRoot}/`) ? path.slice(repoRoot.length + 1) : path
}

const folderName = (path: string): string => path.split('/').filter(Boolean).pop() ?? path

function toRemoveItem(row: ViewRow): RemoveItem {
  return { branch: row.branch, worktreePath: row.worktreePath }
}

function sessionForRow(row: LocalInventoryRow, sessions: SessionInfo[]): SessionInfo | null {
  if (!row.project) return null
  return sessions.find((s) => s.projectId === row.project!.id) ?? null
}

/** The rows of `repoRoot`; throws when git cannot read it, as for a folder that is not a repository. */
async function loadRows(repoRoot: string): Promise<ViewRow[]> {
  const [inventory, sessions] = await Promise.all([
    gitAPI.localInventory(repoRoot),
    window.electronAPI.terminal.listSessions(),
  ])
  if (!Array.isArray(inventory.rows)) throw new Error(`No worktree list for ${repoRoot}`)
  return inventory.rows.map((row) => ({
    ...row,
    repoRoot,
    session: sessionForRow(row, sessions as SessionInfo[]),
  }))
}

/** The reports merged into one; null when none ran. */
function mergeReports(reports: ReportState[]): ReportState {
  const ran = reports.filter((report): report is CleanupReport => report !== null)
  if (ran.length === 0) return null
  return {
    removed: ran.flatMap((report) => report.removed ?? []),
    kept: ran.flatMap((report) => report.kept ?? []),
  }
}

/** Runs the cleanup rules unless told not to, then loads the rows they left; the report is kept
 *  only when a rule acted. Null when git cannot list the workspace's worktrees. */
async function cleanAndLoad(workspace: Workspace, runRules: boolean): Promise<LoadedGroup | null> {
  const report = runRules ? await gitAPI.cleanupRun(workspace.repoRoot).catch(() => null) : null
  const acted = (report?.removed?.length ?? 0) + (report?.kept?.length ?? 0) > 0
  try {
    const rows = await loadRows(workspace.repoRoot)
    return { group: { workspace, rows }, report: acted ? (report as CleanupReport) : null }
  } catch {
    return null
  }
}

async function loadGroups(
  workspaces: Workspace[],
  runRules: boolean
): Promise<{ groups: WorktreeGroup[]; report: ReportState }> {
  const loaded = await Promise.all(workspaces.map((ws) => cleanAndLoad(ws, runRules)))
  const found = loaded.filter((entry): entry is LoadedGroup => entry !== null)
  return {
    groups: found.map((entry) => entry.group),
    report: mergeReports(found.map((e) => e.report)),
  }
}

async function workspacesOf(allWorkspaces: boolean, repoRoot: string | null): Promise<Workspace[]> {
  if (allWorkspaces) {
    const { workspaces } = await window.electronAPI.workspace.list()
    return workspaces.map((ws) => ({ name: ws.name, repoRoot: ws.folderPath }))
  }
  return repoRoot ? [{ name: folderName(repoRoot), repoRoot }] : []
}

/** `current` with the groups of `repoRoots` swapped for their `fresh` load; a group that failed goes. */
function replaceGroups(
  current: WorktreeGroup[],
  repoRoots: string[],
  fresh: WorktreeGroup[]
): WorktreeGroup[] {
  return current.flatMap((group) =>
    repoRoots.includes(group.workspace.repoRoot)
      ? fresh.filter((f) => f.workspace.repoRoot === group.workspace.repoRoot)
      : [group]
  )
}

/** The groups, loaded on mount and reloaded on demand; a load runs the cleanup rules first unless
 *  the reload says not to. */
function useWorktreeGroups(allWorkspaces: boolean, repoRoot: string | null): GroupsState {
  const [groups, setGroups] = useState<WorktreeGroup[]>([])
  const [report, setReport] = useState<ReportState>(null)
  const reload = useCallback(
    async (repoRoots?: string[], options: ReloadOptions = { runRules: true }) => {
      const all = await workspacesOf(allWorkspaces, repoRoot)
      const targets = repoRoots ? all.filter((ws) => repoRoots.includes(ws.repoRoot)) : all
      const loaded = await loadGroups(targets, options.runRules)
      setGroups((current) =>
        repoRoots ? replaceGroups(current, repoRoots, loaded.groups) : loaded.groups
      )
      if (loaded.report) setReport(loaded.report)
    },
    [allWorkspaces, repoRoot]
  )
  useEffect(() => {
    let alive = true
    void workspacesOf(allWorkspaces, repoRoot)
      .then((workspaces) => loadGroups(workspaces, true))
      .then((loaded) => {
        if (!alive) return
        setGroups(loaded.groups)
        setReport(loaded.report)
      })
    return () => {
      alive = false
    }
  }, [allWorkspaces, repoRoot])
  return { groups, report, setReport, reload }
}

/** Removes the rows, each from its own repository, counts the use (failed when none went),
 *  and returns each row's result. */
async function removeAll(rows: ViewRow[]): Promise<RemoveResult[]> {
  const repoRoots = [...new Set(rows.map((row) => row.repoRoot))]
  const answers = await Promise.all(
    repoRoots.map((repoRoot) =>
      gitAPI.removeLocal(
        repoRoot,
        rows.filter((row) => row.repoRoot === repoRoot).map(toRemoveItem)
      )
    )
  )
  const results = answers.flatMap((answer) => answer.results ?? [])
  recordUsage('worktree-remove', results.some((r) => r.ok) ? {} : { failed: true })
  return results
}

interface LossLine {
  text: string
  warning: boolean
}

/** What removing the row loses, in plain words. */
function lossLines(row: ViewRow): LossLine[] {
  const lines: LossLine[] = []
  const changes = changeCount(row)
  if (changes > 0)
    lines.push({
      text: `Deletes ${changes} ${plural(changes, 'uncommitted change')}`,
      warning: true,
    })
  if (row.locked) lines.push({ text: 'Unlocks it', warning: false })
  lines.push({ text: row.merged ? 'Merged' : 'Not merged: its commits go', warning: false })
  return lines
}

function LossRow(props: { row: ViewRow }): React.JSX.Element {
  const name = rowName(props.row)
  return (
    <li className="wt-loss-row">
      <span className="wt-mono wt-ellipsis" title={name}>
        {name}
      </span>
      {lossLines(props.row).map((line) => (
        <span key={line.text} className={line.warning ? 'wt-warning' : 'wt-muted'}>
          {line.text}
        </span>
      ))}
    </li>
  )
}

interface RemoveDialogProps {
  rows: ViewRow[]
  onCancel: () => void
  onDone: (results: RemoveResult[]) => void
}

function RemoveDialog(props: RemoveDialogProps): React.JSX.Element {
  const [removing, setRemoving] = useState(false)
  const confirm = async (): Promise<void> => {
    setRemoving(true)
    props.onDone(await removeAll(props.rows))
  }
  const count = props.rows.length
  return (
    <Dialog
      title={`Remove ${count} ${plural(count, 'worktree')}?`}
      onDismiss={props.onCancel}
      actions={[
        { label: 'Cancel', onSelect: props.onCancel },
        {
          label: removing ? 'Removing…' : `Remove ${count}`,
          tone: 'danger',
          onSelect: confirm,
          disabled: removing,
        },
      ]}
    >
      <ul className="wt-loss-list">
        {props.rows.map((row) => (
          <LossRow key={rowKey(row)} row={row} />
        ))}
      </ul>
      <p>Remote branches stay.</p>
    </Dialog>
  )
}

/** git's refusals in plain words; anything else reads "git refused it". */
const PLAIN_REASONS: Record<string, string> = {
  'open session': 'a terminal runs in it',
  'main worktree': 'main checkout',
  'current branch': 'checked out',
}

function KeptRow(props: { result: RemoveResult }): React.JSX.Element {
  const reason = props.result.reason ?? ''
  const plain = PLAIN_REASONS[reason]
  return (
    <li title={plain ? undefined : reason}>
      {`${props.result.branch ?? props.result.worktreePath}: ${plain ?? 'git refused it'}`}
    </li>
  )
}

/** "Removed N worktrees." and, when git kept some, each with a plain reason. */
function RemovalNoteView(props: { note: RemovalNote }): React.JSX.Element {
  const { removed, kept } = props.note
  return (
    <div role="status" className="wt-note">
      <span>{`Removed ${removed} ${plural(removed, 'worktree')}.`}</span>
      {kept.length > 0 && <span>{` Kept ${kept.length}:`}</span>}
      {kept.length > 0 && (
        <ul className="wt-kept-list">
          {kept.map((result) => (
            <KeptRow key={`${result.branch}:${result.worktreePath}`} result={result} />
          ))}
        </ul>
      )}
    </div>
  )
}

interface SelectCellProps {
  row: ViewRow
  selection: Selection
}

/** A checkbox, or for a blocked row a lock named by the reason. */
function SelectCell({ row, selection }: SelectCellProps): React.JSX.Element {
  if (isBlockedRow(row))
    return <Lock className="wt-lock" role="img" aria-label={worktreeStatus(row)?.text} />
  const key = rowKey(row)
  return (
    <Checkbox
      checked={selection.selected.has(key)}
      label={`Select ${rowName(row)}`}
      onChange={(checked) => selection.toggle(key, checked)}
    />
  )
}

/** Line two: uncommitted changes, the folder (or "Branch only") and the last activity. */
function DetailLine(props: { row: ViewRow }): React.JSX.Element {
  const { row } = props
  const changes = changeCount(row)
  const place =
    row.worktreePath === null ? 'Branch only' : relativePath(row.repoRoot, row.worktreePath)
  return (
    <div className="wt-line wt-muted">
      {changes > 0 && (
        <span className="wt-warning">{`${changes} ${plural(changes, 'uncommitted change')}`}</span>
      )}
      <span className="wt-ellipsis" title={place}>
        {place}
      </span>
      <RelativeTime value={row.modifiedAt ?? row.lastCommitAt} />
    </div>
  )
}

function WorktreeCell(props: { row: ViewRow }): React.JSX.Element {
  const status = worktreeStatus(props.row)
  const name = rowName(props.row)
  return (
    <div className="wt-cell">
      <div className="wt-line">
        <span className="wt-mono wt-ellipsis" title={name}>
          {name}
        </span>
        {status && <Chip tone={status.tone}>{status.text}</Chip>}
      </div>
      <DetailLine row={props.row} />
    </div>
  )
}

function VerdictCell({ row }: { row: ViewRow }): React.JSX.Element | null {
  const verdict = worktreeVerdict(row)
  if (!verdict) return null
  return <Chip tone={verdict.tone}>{verdict.text}</Chip>
}

function columnsFor(
  selection: Selection,
  openRemoval: (rows: ViewRow[]) => void
): DataTableColumn<ViewRow>[] {
  return [
    { id: 'select', header: '', render: (row) => <SelectCell row={row} selection={selection} /> },
    { id: 'worktree', header: 'Worktree', render: (row) => <WorktreeCell row={row} /> },
    { id: 'verdict', header: 'Clean up says', render: (row) => <VerdictCell row={row} /> },
    {
      id: 'actions',
      header: '',
      render: (row) =>
        isBlockedRow(row) ? null : (
          <IconButton
            icon={Trash2}
            label={`Remove ${rowName(row)}`}
            size="sm"
            onClick={() => openRemoval([row])}
          />
        ),
    },
  ]
}

interface GroupSummaryProps {
  group: WorktreeGroup
  /** "Checking" or "Removed N" while "Clean up now" runs; null otherwise. */
  cleanupPhase: string | null
}

/** The workspace's name, folder, worktree count, "N safe" and the cleanup's phase in it. */
function GroupSummary({ group, cleanupPhase }: GroupSummaryProps): React.JSX.Element {
  const safe = group.rows.filter(isSafeRow).length
  const { name, repoRoot } = group.workspace
  return (
    <div role="group" aria-label={name} className="wt-group">
      <span className="wt-group-name">{name}</span>
      <span className="wt-muted wt-ellipsis" title={repoRoot}>
        {repoRoot}
      </span>
      <span className="wt-muted">{`${group.rows.length} ${plural(group.rows.length, 'worktree')}`}</span>
      {safe > 0 && <Chip tone="good">{`${safe} safe`}</Chip>}
      {cleanupPhase !== null && <Chip tone="neutral">{cleanupPhase}</Chip>}
    </div>
  )
}

function cleanupPhase(progress: CleanupProgress | null, repoRoot: string): string | null {
  if (!progress) return null
  const removed = progress.removed[repoRoot]
  return removed === undefined ? 'Checking' : `Removed ${removed}`
}

interface TableView {
  filter: VerdictFilter
  folding: Folding
  progress: CleanupProgress | null
}

/** A table group per workspace with a row the filter keeps. */
function tableGroups(groups: WorktreeGroup[], view: TableView): DataTableGroup<ViewRow>[] {
  const { filter, folding, progress } = view
  return groups
    .map((group) => {
      const id = group.workspace.repoRoot
      return {
        id,
        summary: <GroupSummary group={group} cleanupPhase={cleanupPhase(progress, id)} />,
        rows: filter === 'all' ? group.rows : group.rows.filter((row) => hasVerdict(row, filter)),
        collapsed: folding.folded.has(id),
        onToggle: () => folding.toggle(id),
      }
    })
    .filter((group) => group.rows.length > 0 || filter === 'all')
}

/** "N worktrees in M workspaces.", without the workspaces for one repository. */
function summarySentence(groups: WorktreeGroup[], allWorkspaces: boolean): string {
  const rows = groups.flatMap((group) => group.rows)
  const where = allWorkspaces ? ` in ${groups.length} ${plural(groups.length, 'workspace')}` : ''
  return `${rows.length} ${plural(rows.length, 'worktree')}${where}.`
}

/** "2 of 7 worktrees are safe to remove.": the page's headline, from each row's verdict. */
function safeSentence(groups: WorktreeGroup[]): string {
  const rows = groups.flatMap((group) => group.rows)
  const safe = rows.filter(isSafeRow).length
  return `${safe} of ${rows.length} ${plural(rows.length, 'worktree')} ${plural(safe, 'is', 'are')} safe to remove.`
}

interface VerdictFilterBarProps {
  rows: ViewRow[]
  value: VerdictFilter
  onChange: (value: VerdictFilter) => void
}

/** "All N" and a choice per verdict with its count. */
function VerdictFilterBar({ rows, value, onChange }: VerdictFilterBarProps): React.JSX.Element {
  const options = [
    { value: 'all' as const, label: `All ${rows.length}` },
    ...VERDICT_FILTERS.map((verdict) => ({
      value: verdict,
      label: `${verdict} ${rows.filter((row) => hasVerdict(row, verdict)).length}`,
    })),
  ]
  return (
    <SegmentedControl label="Show" size="sm" options={options} value={value} onChange={onChange} />
  )
}

/** "Clean up now", or while it runs a spinner and "Cleaning up, X of Y workspaces". */
function CleanupButton(props: {
  progress: CleanupProgress | null
  onCleanup: () => void
}): React.JSX.Element {
  const { progress } = props
  if (!progress)
    return (
      <Button variant="primary" size="sm" icon={Trash2} onClick={props.onCleanup}>
        Clean up now
      </Button>
    )
  const done = Object.keys(progress.removed).length
  return (
    <Button variant="primary" size="sm" disabled aria-busy="true">
      <LoaderCircle aria-hidden="true" className="tmui-button__icon tmui-spin" />
      {`Cleaning up, ${done} of ${progress.total} ${plural(progress.total, 'workspace')}`}
    </Button>
  )
}

interface ToolbarProps {
  headline: string
  summary: string
  selectedCount: number
  safeCount: number
  allFolded: boolean
  progress: CleanupProgress | null
  onCleanup: () => void
  onRemove: () => void
  onRemoveSafe: () => void
  onToggleAll: () => void
  onRefresh: () => void
}

function Toolbar(props: ToolbarProps): React.JSX.Element {
  return (
    <div className="wt-toolbar">
      <div className="wt-heading">
        <span className="wt-muted">{props.summary}</span>
        <h1 className="wt-title">{props.headline}</h1>
      </div>
      <ToolbarActions {...props} />
    </div>
  )
}

function ToolbarActions(props: ToolbarProps): React.JSX.Element {
  return (
    <div className="wt-actions">
      <CleanupButton progress={props.progress} onCleanup={props.onCleanup} />
      {props.safeCount > 0 && (
        <Button variant="secondary" size="sm" onClick={props.onRemoveSafe}>
          {`Remove ${props.safeCount} safe`}
        </Button>
      )}
      {props.selectedCount > 0 && (
        <Button variant="danger" size="sm" onClick={props.onRemove}>
          {`Remove ${props.selectedCount}`}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={props.onToggleAll}>
        {props.allFolded ? 'Expand all' : 'Collapse all'}
      </Button>
      <IconButton
        icon={RefreshCw}
        label="Refresh"
        size="sm"
        disabled={props.progress !== null}
        onClick={props.onRefresh}
      />
    </div>
  )
}

const FOLDED_KEY = 'worktrees.folded'

function loadFolded(): ReadonlySet<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

/** Which workspaces are folded, kept in localStorage so a fold outlives the view. */
function useFolding(): Folding {
  const [folded, setFolded] = useState<ReadonlySet<string>>(loadFolded)
  useEffect(() => localStorage.setItem(FOLDED_KEY, JSON.stringify([...folded])), [folded])
  const toggle = (repoRoot: string): void =>
    setFolded((current) => {
      const next = new Set(current)
      if (!next.delete(repoRoot)) next.add(repoRoot)
      return next
    })
  return { folded, toggle, setAll: (repoRoots) => setFolded(new Set(repoRoots)) }
}

function useSelection(): Selection {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const toggle = (key: string, checked: boolean): void =>
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(key)
      else next.delete(key)
      return next
    })
  const clear = (): void => setSelected(new Set())
  return { selected, toggle, clear }
}

function useRemoval(clear: () => void, reload: GroupsState['reload']): RemovalState {
  const [removing, setRemoving] = useState<ViewRow[] | null>(null)
  const [note, setNote] = useState<RemovalNote | null>(null)
  const onRemoved = (results: RemoveResult[]): void => {
    const repoRoots = [...new Set((removing ?? []).map((row) => row.repoRoot))]
    setRemoving(null)
    clear()
    setNote({ removed: results.filter((r) => r.ok).length, kept: results.filter((r) => !r.ok) })
    void reload(repoRoots)
  }
  return { removing, note, open: setRemoving, close: () => setRemoving(null), onRemoved }
}

interface CleanupAfter {
  setReport: (report: ReportState) => void
  reload: GroupsState['reload']
}

/** "Clean up now": runs the rules in every group, tells `onRan` as each ends, counts the use, shows
 *  what happened and reloads without running the rules again. */
async function cleanNow(
  repoRoots: string[],
  onRan: (repoRoot: string, report: CleanupReport | null) => void,
  after: CleanupAfter
): Promise<void> {
  const reports = await Promise.all(
    repoRoots.map(async (repoRoot) => {
      const report = await gitAPI.cleanupRun(repoRoot).catch(() => null)
      onRan(repoRoot, report)
      return report
    })
  )
  const report = mergeReports(reports)
  recordUsage('worktree-cleanup', report ? {} : { failed: true })
  if (report) after.setReport(report)
  await after.reload(undefined, { runRules: false })
}

function useCleanup(after: CleanupAfter): CleanupState {
  const [progress, setProgress] = useState<CleanupProgress | null>(null)
  const onRan = (repoRoot: string, report: CleanupReport | null): void =>
    setProgress(
      (current) =>
        current && {
          ...current,
          removed: { ...current.removed, [repoRoot]: report?.removed?.length ?? 0 },
        }
    )
  const run = (repoRoots: string[]): void => {
    setProgress({ total: repoRoots.length, removed: {} })
    void cleanNow(repoRoots, onRan, after).finally(() => setProgress(null))
  }
  return { progress, run }
}

function ReportRow(props: { entry: CleanupReport['kept'][number]; removed: boolean }) {
  const { entry, removed } = props
  return (
    <li className="wt-report-row">
      <span className="wt-mono wt-ellipsis">{entry.branch ?? entry.worktreePath}</span>
      <Chip tone={removed ? 'good' : 'waiting'}>{removed ? 'removed' : 'kept'}</Chip>
      <span className="wt-muted wt-ellipsis">{entry.reason}</span>
    </li>
  )
}

/** "Cleanup removed N worktrees and kept M", and a row per branch with its reason. */
function CleanupReportView(props: { report: CleanupReport }): React.JSX.Element {
  const { removed, kept } = props.report
  return (
    <section className="wt-report" aria-label="Cleanup report">
      <h3 className="wt-report-title">
        {`Cleanup removed ${removed.length} ${plural(removed.length, 'worktree')} and kept ${kept.length}`}
        <span className="wt-muted"> by your rules in Settings</span>
      </h3>
      <ul className="wt-report-list">
        {removed.map((entry, i) => (
          <ReportRow key={`r:${i}`} entry={entry} removed />
        ))}
        {kept.map((entry, i) => (
          <ReportRow key={`k:${i}`} entry={entry} removed={false} />
        ))}
      </ul>
    </section>
  )
}

interface ManagerViewProps {
  groups: WorktreeGroup[]
  allWorkspaces: boolean
  report: ReportState
  selection: Selection
  removal: RemovalState
  cleanup: CleanupState
  onRefresh: () => void
}

function toolbarProps(props: ManagerViewProps, folding: Folding): ToolbarProps {
  const { groups, selection, removal } = props
  const rows = groups.flatMap((group) => group.rows)
  const selectedRows = rows.filter((row) => selection.selected.has(rowKey(row)))
  const safeRows = rows.filter(isSafeRow)
  const repoRoots = groups.map((group) => group.workspace.repoRoot)
  const allFolded = repoRoots.length > 0 && repoRoots.every((id) => folding.folded.has(id))
  return {
    headline: safeSentence(groups),
    summary: summarySentence(groups, props.allWorkspaces),
    selectedCount: selectedRows.length,
    safeCount: safeRows.length,
    allFolded,
    progress: props.cleanup.progress,
    onCleanup: () => props.cleanup.run(repoRoots),
    onRemove: () => removal.open(selectedRows),
    onRemoveSafe: () => removal.open(safeRows),
    onToggleAll: () => folding.setAll(allFolded ? [] : repoRoots),
    onRefresh: props.onRefresh,
  }
}

/** The toolbar, the notes, the verdict filter, the grouped table and the removal dialog. */
function ManagerView(props: ManagerViewProps): React.JSX.Element {
  const { groups, selection, removal } = props
  const [filter, setFilter] = useState<VerdictFilter>('all')
  const folding = useFolding()
  const view = { filter, folding, progress: props.cleanup.progress }
  return (
    <div className="wt-view">
      <Toolbar {...toolbarProps(props, folding)} />
      {removal.note !== null && <RemovalNoteView note={removal.note} />}
      {props.report !== null && <CleanupReportView report={props.report} />}
      <VerdictFilterBar
        rows={groups.flatMap((group) => group.rows)}
        value={filter}
        onChange={setFilter}
      />
      <DataTable
        label="Worktrees"
        columns={columnsFor(selection, removal.open)}
        groups={tableGroups(groups, view)}
        rowKey={rowKey}
      />
      {removal.removing !== null && (
        <RemoveDialog rows={removal.removing} onCancel={removal.close} onDone={removal.onRemoved} />
      )}
    </div>
  )
}

/** The worktree manager: the local branches and worktrees of one repository or of every
 *  workspace, grouped by workspace, and the cleanup of the stale ones. */
export function WorktreeManager(props: WorktreeManagerProps): React.JSX.Element {
  const allWorkspaces = 'allWorkspaces' in props
  const repoRoot = 'repoRoot' in props ? props.repoRoot : null
  const { groups, report, setReport, reload } = useWorktreeGroups(allWorkspaces, repoRoot)
  const selection = useSelection()
  const removal = useRemoval(selection.clear, reload)
  const cleanup = useCleanup({ setReport, reload })
  if (!allWorkspaces && !repoRoot)
    return (
      <EmptyState
        heading="No repository"
        description="Pick a repository first."
        actions={[{ label: 'OK', onSelect: () => {} }]}
      />
    )
  const onRefresh = (): void => void reload()
  const view = { groups, allWorkspaces, report, selection, removal, cleanup, onRefresh }
  return <ManagerView {...view} />
}
