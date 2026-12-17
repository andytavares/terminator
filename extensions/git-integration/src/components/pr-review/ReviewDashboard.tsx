import { AlertTriangle, ListFilter } from 'lucide-react'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Button,
  Tab,
  TabList,
  TabPanel,
  TabsRoot,
  formatRelativeTime,
} from '@terminator/extension-ui'
import { z } from 'zod'
import { githubAPI } from '../../api/github'
import { DashboardPRSchema, type DashboardPR } from '../../schemas/pr-review.schema'
import { dashboardToSortable, sortPrs } from '../../review/sort-prs'
import { useReviewUiStore } from '../../stores/review-ui.store'
import { PrList, PrListLegend, type PrListRow } from './PrList'
import { prRowText, type PrRowFacts } from '../../review/pr-row-text'
import { SortSelect } from './SortSelect'
import { RepoPicker } from './RepoPicker'
import { RepoFilter } from './RepoFilter'
import { plural } from '@terminator/extension-sdk'
import { choose, errorMessageOf } from '../text'
import './review-dashboard.css'

type Tab = 'needs' | 'mine' | 'involved'

const FOCUS_REFRESH_MS = 2 * 60 * 1000
const TICK_MS = 60 * 1000
const CAPPED_COUNT = '50+'

const SECTIONS = ['re-review', 'requested', 'team', 'mine', 'involved'] as const

const SECTION_LABEL: Record<(typeof SECTIONS)[number], string> = {
  're-review': 'Re-review',
  requested: 'Requested',
  team: 'Team',
  mine: 'My PRs',
  involved: 'Involved',
}

const FailedSectionSchema = z.object({ section: z.enum(SECTIONS), error: z.string() })

const DashboardResultSchema = z.union([
  z.object({
    prs: z.array(DashboardPRSchema),
    login: z.string(),
    fetchedAt: z.string(),
    failed: z.array(FailedSectionSchema).optional(),
    capped: z.array(z.enum(SECTIONS)).optional(),
    scopedTo: z.number().optional(),
  }),
  z.object({ error: z.string() }),
])

type DashboardResult = z.infer<typeof DashboardResultSchema>
type FailedSection = z.infer<typeof FailedSectionSchema>

/** The command that failed carries the whole GraphQL query; the reader needs only gh's own line. */
function shortError(message: string): string {
  const at = message.lastIndexOf('gh:')
  if (at >= 0) return message.slice(at).split('\n')[0].trim()
  const lines = message.split('\n').filter((l) => l.trim())
  return (lines[lines.length - 1] ?? message).trim()
}

const SECTION_LIST = new Intl.ListFormat('en', { type: 'conjunction' })

function failedSummary(failed: FailedSection[]): string {
  return `Couldn't load ${SECTION_LIST.format(failed.map((f) => SECTION_LABEL[f.section]))}.`
}

function failedReasons(failed: FailedSection[]): string {
  return [...new Set(failed.map((f) => shortError(f.error)))].join('\n')
}

async function fetchDashboard(): Promise<DashboardResult> {
  const raw = await githubAPI.dashboardSearch()
  return DashboardResultSchema.parse(raw)
}

interface ReviewSettings {
  cloneFolder: string
  repos: string[]
}

function settingsFrom(raw: { cloneFolder?: unknown; repos?: unknown } | null): ReviewSettings {
  const cloneFolder = raw?.cloneFolder
  const repos = raw?.repos
  return {
    cloneFolder: choose(typeof cloneFolder === 'string', cloneFolder as string, ''),
    repos: choose(Array.isArray(repos), repos as string[], []),
  }
}

async function fetchSettings(): Promise<ReviewSettings> {
  try {
    const raw = (await githubAPI.reviewSettings()) as {
      cloneFolder?: unknown
      repos?: unknown
    } | null
    return settingsFrom(raw)
  } catch {
    return { cloneFolder: '', repos: [] }
  }
}

function repoRootFor(pr: DashboardPR): string {
  return pr.localRepoRoot ?? `gh:${pr.repo}`
}

/** Opens the pull request's review window, with its overview first. */
function openReview(repoRoot: string, prNumber: number): void {
  void window.electronAPI.extensionBridge.invoke('window:open-pr-review', {
    repoRoot,
    prNumber: String(prNumber),
    showOverview: 'true',
  })
}

interface CloneState {
  status: 'cloning' | 'error'
  message?: string
}

/** What every row in the dashboard shares. */
interface RowContext {
  showRepo: boolean
  onOpen: (pr: DashboardPR) => void
  cloneFolder: string
  cloneStatus: Record<number, CloneState>
  onClone: (pr: DashboardPR) => void
}

function CloneButton(props: {
  pr: DashboardPR
  state?: CloneState
  onClone: RowContext['onClone']
}) {
  const cloning = props.state?.status === 'cloning'
  return (
    <Button
      size="sm"
      className="rd-row-action"
      disabled={cloning}
      onClick={(e) => {
        e.stopPropagation()
        props.onClone(props.pr)
      }}
    >
      {choose(cloning, 'Cloning…', 'Clone and review')}
    </Button>
  )
}

type Section = DashboardPR['section']

const NEEDS_SECTIONS: Section[] = ['requested', 're-review', 'team']

/** Re-reviews and shared reviews say so; your own pull requests say where their review stands. */
function sectionFacts(pr: DashboardPR): Partial<PrRowFacts> {
  if (NEEDS_SECTIONS.includes(pr.section)) {
    return { commitsSinceMyReview: pr.commitsSinceMyReview, reviewerCount: pr.reviewerCount }
  }
  if (pr.section === 'mine') {
    return { reviewDecision: pr.reviewDecision, unresolvedThreads: pr.unresolvedThreads }
  }
  return {}
}

function dashboardRowText(pr: DashboardPR, showRepo: boolean) {
  return prRowText({
    ...pr,
    ...sectionFacts(pr),
    openedAt: pr.createdAt,
    repo: choose(showRepo, pr.repo, undefined),
    isDraft: false,
    cloned: pr.localRepoRoot !== null,
    waitsOnYou: NEEDS_SECTIONS.includes(pr.section),
    agentFindingCount: 0,
  })
}

function dashboardListRow(pr: DashboardPR, ctx: RowContext): PrListRow {
  const cloneState = ctx.cloneStatus[pr.number]
  const canClone = !pr.localRepoRoot && !!ctx.cloneFolder
  return {
    pr,
    text: dashboardRowText(pr, ctx.showRepo),
    testId: `row-${pr.number}`,
    onOpen: () => ctx.onOpen(pr),
    action: canClone && <CloneButton pr={pr} state={cloneState} onClone={ctx.onClone} />,
    extra: cloneState?.status === 'error' && (
      <span className="rd-clone-error">{cloneState.message}</span>
    ),
  }
}

interface DashboardData {
  prs: DashboardPR[]
  failed: FailedSection[]
  scopedTo: number
  capped: string[]
  fetchedAt: Date | null
}

const EMPTY_DATA: DashboardData = { prs: [], failed: [], scopedTo: 0, capped: [], fetchedAt: null }

/** The error to show for an answer, or null when there is data to show. */
function resultError(result: DashboardResult): string | null {
  if ('error' in result) return shortError(result.error)
  const failed = result.failed ?? []
  // Every section failing is a failure of the whole search.
  if (failed.length >= SECTIONS.length) return shortError(failed[0].error)
  return null
}

function resultData(result: Exclude<DashboardResult, { error: string }>): DashboardData {
  return {
    prs: result.prs,
    failed: result.failed ?? [],
    scopedTo: result.scopedTo ?? 0,
    capped: result.capped ?? [],
    fetchedAt: new Date(result.fetchedAt),
  }
}

/** Reloads when another window changes a review, and on focus when the data is two minutes old. */
function useReloadTriggers(load: () => Promise<void>, lastFetchRef: { current: number }) {
  useEffect(
    () => window.electronAPI.extensionBridge.on('reviews:changed', () => void load()),
    [load]
  )
  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - lastFetchRef.current >= FOCUS_REFRESH_MS) load()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [load, lastFetchRef])
}

/** Re-renders every minute so "Updated 3 min ago" stays true. */
function useMinuteTick() {
  const [, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), TICK_MS)
    return () => clearInterval(id)
  }, [])
}

function useDashboardData() {
  const [data, setData] = useState<DashboardData>(EMPTY_DATA)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const lastFetchRef = useRef<number>(0)
  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await fetchDashboard()
      const problem = resultError(result)
      if (problem) setError(problem)
      if (problem && !('error' in result)) setData((d) => ({ ...d, failed: [] }))
      if (!problem && !('error' in result)) setData(resultData(result))
    } catch (err) {
      setError(errorMessageOf(err))
    } finally {
      setLoading(false)
      lastFetchRef.current = Date.now()
    }
  }, [])
  useReloadTriggers(load, lastFetchRef)
  useMinuteTick()
  return { data, loading, error, load }
}

type Dashboard = ReturnType<typeof useDashboardData>

/** The clone folder and the repositories the dashboard is scoped to. */
function useReviewSettings(load: () => Promise<void>) {
  const [cloneFolder, setCloneFolder] = useState('')
  const [selectedRepos, setSelectedRepos] = useState<string[]>([])
  useEffect(() => {
    load()
    void fetchSettings().then((s) => {
      setCloneFolder(s.cloneFolder)
      setSelectedRepos(s.repos)
    })
  }, [load])
  const refreshRepos = () => void fetchSettings().then((s) => setSelectedRepos(s.repos))
  return { cloneFolder, selectedRepos, refreshRepos }
}

type Settings = ReturnType<typeof useReviewSettings>

function withoutKey<T>(record: Record<number, T>, key: number): Record<number, T> {
  const next = { ...record }
  delete next[key]
  return next
}

/** Clones a pull request's repository into the clone folder, then opens its review. */
function useClone(cloneFolder: string) {
  const [cloneStatus, setCloneStatus] = useState<Record<number, CloneState>>({})
  const setState = (prNumber: number, state: CloneState) =>
    setCloneStatus((prev) => ({ ...prev, [prNumber]: state }))
  const handleClone = async (pr: DashboardPR) => {
    setState(pr.number, { status: 'cloning' })
    try {
      const result = (await githubAPI.cloneRepo(pr.repo, cloneFolder)) as {
        repoRoot?: string
      } | null
      setCloneStatus((prev) => withoutKey(prev, pr.number))
      if (result?.repoRoot) openReview(result.repoRoot, pr.number)
    } catch (err) {
      setState(pr.number, { status: 'error', message: errorMessageOf(err) })
    }
  }
  return { cloneStatus, handleClone }
}

/** The pull requests of each section, sorted, and the count each tab shows. */
function groupSections(data: DashboardData, sort: Parameters<typeof sortPrs>[1]) {
  const sorted = (section: Section) =>
    sortPrs(
      data.prs.filter((p) => p.section === section),
      sort,
      dashboardToSortable
    )
  const groups = {
    reReview: sorted('re-review'),
    requested: sorted('requested'),
    team: sorted('team'),
    mine: sorted('mine'),
    involved: sorted('involved'),
  }
  const needsYou = [...groups.requested, ...groups.reReview, ...groups.team]
  return { ...groups, needsYou }
}

/** The number to show for rows from `sections`: "50+" when the search stopped at its cap. */
function sectionCount(capped: string[], rows: DashboardPR[], sections: Section[]): string {
  if (sections.some((section) => capped.includes(section))) return CAPPED_COUNT
  return String(rows.length)
}

interface SectionSpec {
  title: string
  rows: DashboardPR[]
  sections: Section[]
}

function DashboardSection(props: { spec: SectionSpec; ctx: RowContext; capped: string[] }) {
  const { spec, ctx, capped } = props
  if (spec.rows.length === 0) return null
  return (
    <section className="rd-sec" aria-label={spec.title}>
      <div className="rd-grp">
        <span>{spec.title}</span>
        <span className="rd-ct">{sectionCount(capped, spec.rows, spec.sections)}</span>
      </div>
      <PrList heading={null} rows={spec.rows.map((pr) => dashboardListRow(pr, ctx))} />
    </section>
  )
}

type Groups = ReturnType<typeof groupSections>

interface PanelProps {
  groups: Groups
  ctx: RowContext
  capped: string[]
}

function needsSpecs(groups: Groups): SectionSpec[] {
  return [
    {
      title: 'REQUESTED OF YOU',
      rows: groups.requested,
      sections: ['requested'],
    },
    {
      title: 'RE-REVIEW · NEW COMMITS SINCE YOU REVIEWED',
      rows: groups.reReview,
      sections: ['re-review'],
    },
    { title: 'REQUESTED OF YOUR TEAM', rows: groups.team, sections: ['team'] },
  ]
}

function NeedsPanel({ groups, ctx, capped }: PanelProps) {
  const { needsYou } = groups
  return (
    <TabPanel id="needs">
      {needsYou.length === 0 && <div className="rd-empty">Nothing needs you</div>}
      {needsSpecs(groups).map((spec) => (
        <DashboardSection key={spec.title} spec={spec} ctx={ctx} capped={capped} />
      ))}
    </TabPanel>
  )
}

function SingleSectionPanel(props: {
  id: Tab
  spec: SectionSpec
  ctx: RowContext
  capped: string[]
}) {
  return (
    <TabPanel id={props.id}>
      {props.spec.rows.length === 0 && <div className="rd-empty">Nothing needs you</div>}
      <DashboardSection spec={props.spec} ctx={props.ctx} capped={props.capped} />
    </TabPanel>
  )
}

function DashboardPanels({ groups, ctx, capped }: PanelProps) {
  const mine: SectionSpec = {
    title: 'YOUR OPEN PRS',
    rows: groups.mine,
    sections: ['mine'],
  }
  const involved: SectionSpec = {
    title: 'MENTIONED, ASSIGNED OR COMMENTED',
    rows: groups.involved,
    sections: ['involved'],
  }
  return (
    <>
      <NeedsPanel groups={groups} ctx={ctx} capped={capped} />
      <SingleSectionPanel id="mine" spec={mine} ctx={ctx} capped={capped} />
      <SingleSectionPanel id="involved" spec={involved} ctx={ctx} capped={capped} />
    </>
  )
}

function TabCount(props: { id: Tab; name: string; count: string }) {
  return (
    <Tab id={props.id} accessibleName={`${props.name}, ${props.count}`}>
      {props.name}
      <span className="tmui-tabs__count">{props.count}</span>
    </Tab>
  )
}

/** The three lists as one segmented control: Needs you, Yours, Involved. */
function DashboardTabs({ groups, capped }: { groups: Groups; capped: string[] }) {
  return (
    <TabList label="Dashboard sections" className="rd-seg">
      <TabCount
        id="needs"
        name="Needs you"
        count={sectionCount(capped, groups.needsYou, NEEDS_SECTIONS)}
      />
      <TabCount id="mine" name="Yours" count={sectionCount(capped, groups.mine, ['mine'])} />
      <TabCount
        id="involved"
        name="Involved"
        count={sectionCount(capped, groups.involved, ['involved'])}
      />
    </TabList>
  )
}

/** "2 pull requests need you", with an attention dot, or a ready one when none do. */
function WaitingState({ count }: { count: string }) {
  const none = count === '0'
  const words = choose(count === '1', 'pull request needs', 'pull requests need')
  return (
    <span className="rd-state">
      <span className="rd-dot" data-state={choose(none, 'ready', 'attention')} />
      {choose(none, 'Nothing needs you', `${count} ${words} you`)}
    </span>
  )
}

function SortRow() {
  const { dashboardSort, setDashboardSort } = useReviewUiStore()
  return (
    <div className="rd-tools">
      <span className="rd-sp" />
      <SortSelect value={dashboardSort} onChange={setDashboardSort} />
    </div>
  )
}

function scopeLabelOf(selectedCount: number, scopedTo: number): string {
  const scopeCount = selectedCount || scopedTo
  if (scopeCount === 0) return 'All repositories'
  return `${scopeCount} ${plural(scopeCount, 'repository', 'repositories')}`
}

function updatedText(fetchedAt: Date | null): string {
  if (!fetchedAt) return ''
  return `Updated ${formatRelativeTime(fetchedAt)}`
}

interface BarProps {
  dash: Dashboard
  settings: Settings
  filter: RepoFilterState
  openPicker: () => void
}

/** The top bar: the page name, which repository it shows, the search scope and Refresh. */
function DashboardBar({ dash, settings, filter, openPicker }: BarProps) {
  const scopeLabel = scopeLabelOf(settings.selectedRepos.length, dash.data.scopedTo)
  return (
    <div className="rd-bar" data-testid="dashboard-bar">
      <span className="rd-t">Reviews</span>
      <span className="rd-sp" />
      <RepoFilter repos={filter.repos} value={filter.repo} onChange={filter.setRepo} />
      <Button
        aria-label={`${scopeLabel}, choose repositories`}
        icon={ListFilter}
        onClick={openPicker}
      >
        {scopeLabel}
      </Button>
      <Button onClick={dash.load} disabled={dash.loading}>
        Refresh
      </Button>
    </div>
  )
}

/** When it was updated and the lists, over the headline that says how many wait on you. */
function DashboardHead({ dash, groups }: { dash: Dashboard; groups: Groups }) {
  const { capped } = dash.data
  return (
    <header className="rd-head">
      <div className="rd-kicker">
        <span className="rd-note">{updatedText(dash.data.fetchedAt)}</span>
        <span className="rd-sp" />
        <DashboardTabs groups={groups} capped={capped} />
      </div>
      <h1 className="rd-headline">
        <WaitingState count={sectionCount(capped, groups.needsYou, NEEDS_SECTIONS)} />
      </h1>
    </header>
  )
}

function ProblemActions(props: { onRetry: () => void; openPicker: () => void }) {
  return (
    <>
      <Button size="sm" onClick={props.onRetry}>
        Try again
      </Button>
      <Button size="sm" onClick={props.openPicker}>
        Choose repositories
      </Button>
    </>
  )
}

const SIGNED_OUT = /not logged in|gh auth login|bad credentials|HTTP 401/i

function LikelyFix({ error }: { error: string }) {
  if (!SIGNED_OUT.test(error)) {
    return <p>Check your connection and that gh works in a terminal, then try again.</p>
  }
  return (
    <p>
      Run <code>gh auth login</code> in a terminal, then try again.
    </p>
  )
}

function DashboardLoadError({ error, actions }: { error: string; actions: React.ReactNode }) {
  return (
    <div className="rd-error" role="alert">
      <span className="rd-error-icon">
        <AlertTriangle aria-hidden="true" className="tm-icon" />
      </span>
      <div className="rd-error-body">
        <h2 className="rd-error-t">Couldn&apos;t load your pull requests</h2>
        <LikelyFix error={error} />
        <div className="rd-error-actions">{actions}</div>
        <details>
          <summary>Show details</summary>
          <pre>{error}</pre>
        </details>
      </div>
    </div>
  )
}

function LoadProblems({ dash, openPicker }: { dash: Dashboard; openPicker: () => void }) {
  const { error } = dash
  const { failed } = dash.data
  const actions = <ProblemActions onRetry={dash.load} openPicker={openPicker} />
  if (error) return <DashboardLoadError error={error} actions={actions} />
  if (failed.length === 0) return null
  return (
    <div className="rd-failed" role="alert">
      <AlertTriangle aria-hidden="true" className="tm-icon" />
      <span>{failedSummary(failed)}</span>
      <details>
        <summary>Show details</summary>
        <pre>{failedReasons(failed)}</pre>
      </details>
      <span className="rd-sp" />
      {actions}
    </div>
  )
}

const ALL_REPOSITORIES = ''

/** The repository the page shows: the one chosen, else the workspace's own, else all of them. */
function useRepoFilter(prs: DashboardPR[], repoRoot: string | null) {
  const [chosen, setChosen] = useState<string | null>(null)
  const workspaceRepo = prs.find((pr) => repoRoot && pr.localRepoRoot === repoRoot)?.repo
  const repo = chosen ?? workspaceRepo ?? ALL_REPOSITORIES
  const repos = [...new Set(prs.map((pr) => pr.repo))].sort()
  const shown = choose(
    repo === ALL_REPOSITORIES,
    prs,
    prs.filter((pr) => pr.repo === repo)
  )
  return { repo, repos, shown, setRepo: setChosen }
}

type RepoFilterState = ReturnType<typeof useRepoFilter>

function useDashboard(repoRoot: string | null) {
  const dash = useDashboardData()
  const filter = useRepoFilter(dash.data.prs, repoRoot)
  const settings = useReviewSettings(dash.load)
  const { cloneStatus, handleClone } = useClone(settings.cloneFolder)
  const [pickerOpen, setPickerOpen] = useState(false)
  const { dashboardSort } = useReviewUiStore()
  const groups = groupSections({ ...dash.data, prs: filter.shown }, dashboardSort)
  const ctx: RowContext = {
    showRepo: new Set(filter.shown.map((p) => p.repo)).size > 1,
    onOpen: (pr) => openReview(repoRootFor(pr), pr.number),
    cloneFolder: settings.cloneFolder,
    cloneStatus,
    onClone: handleClone,
  }
  const handleSaved = () => {
    setPickerOpen(false)
    settings.refreshRepos()
    void dash.load()
  }
  return { dash, settings, filter, groups, ctx, pickerOpen, setPickerOpen, handleSaved }
}

/** The review page: the band's Reviews view shows every repository, a workspace its own first. */
export function ReviewDashboard(props: { repoRoot?: string | null }): React.JSX.Element {
  const d = useDashboard(props.repoRoot ?? null)
  const [activeTab, setActiveTab] = useState<Tab>('needs')
  const { dash } = d
  const openPicker = () => d.setPickerOpen(true)
  return (
    <TabsRoot selectedId={activeTab} onSelect={setActiveTab}>
      <div className="rd-app">
        <DashboardBar dash={dash} settings={d.settings} filter={d.filter} openPicker={openPicker} />
        <DashboardHead dash={dash} groups={d.groups} />
        {d.pickerOpen && (
          <RepoPicker
            initial={d.settings.selectedRepos}
            onClose={() => d.setPickerOpen(false)}
            onSaved={d.handleSaved}
          />
        )}
        <SortRow />
        {dash.loading && <div className="rd-note rd-loading">Loading reviews…</div>}
        {!dash.loading && <LoadProblems dash={dash} openPicker={openPicker} />}
        {!dash.loading && !dash.error && (
          <DashboardPanels groups={d.groups} ctx={d.ctx} capped={dash.data.capped} />
        )}
        <PrListLegend />
      </div>
    </TabsRoot>
  )
}
