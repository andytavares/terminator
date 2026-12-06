import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button, StateTag, type Lane, type StateTagState } from '@terminator/extension-ui'
import { useShallow } from 'zustand/react/shallow'
import { useReviewUiStore } from '../../stores/review-ui.store'
import { usePrReviewStore } from '../../stores/pr-review.store'
import { reviewAgentAPI } from '../../api/review-agent'
import type { DraftComment, PrReviewDetail, Thread } from '../../schemas/pr-review.schema'
import type { AgentFinding, AgentRun, AgentScope } from '../../schemas/review-agent.schema'
import { findingLabel, findingState } from '../../review/review-state'
import { RichContent } from './RichContent'
import { choose } from '../text'
import {
  fileName,
  requestAgentRun,
  scopeKeyOf,
  scopeLabel,
  useDefaultModel,
  type AgentModel,
} from './agent-ask'
import './agent-panel.css'

interface Props {
  repoRoot: string
  pr: PrReviewDetail
  /** Opens the decision bar's ask form: Ask again and Try again lead there. */
  onAsk: () => void
}

const SCOPE_FIELDS = ['kind', 'path', 'startLine', 'endLine', 'side', 'chapter'] as const

function scopesEqual(a: AgentScope, b: AgentScope): boolean {
  return SCOPE_FIELDS.every((field) => a[field] === b[field])
}

/** Activity lines plus the seconds since the run started, ticking once a second. */
function RunningNote({ activity, startedAt }: { activity: string[]; startedAt: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const elapsedSeconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000))
  return (
    <p className="ap-note" key={now}>
      {[...activity, `${elapsedSeconds} s`].join(' · ')}
    </p>
  )
}

function useRailStore() {
  return useReviewUiStore(
    useShallow((s) => ({
      agentPanelScope: s.agentPanelScope,
      agentPanelRequest: s.agentPanelRequest,
      agentPanelAutoStart: s.agentPanelAutoStart,
      agentRuns: s.agentRuns,
      upsertAgentRun: s.upsertAgentRun,
      requestComposer: s.requestComposer,
    }))
  )
}

type RailStore = ReturnType<typeof useRailStore>

/** Starts the requested run once per scope when the diff asked to run straight away. */
function useAutoStart(props: Props, store: RailStore) {
  const autoStartedFor = useRef<string | null>(null)
  const [model, setModel] = useState<AgentModel>('sonnet')
  useDefaultModel(setModel)
  const { agentPanelAutoStart, agentPanelScope, agentPanelRequest, upsertAgentRun } = store
  const { repoRoot, pr } = props
  const scopeKey = scopeKeyOf(agentPanelScope)
  useEffect(() => {
    if (!agentPanelAutoStart || !agentPanelScope || autoStartedFor.current === scopeKey) return
    autoStartedFor.current = scopeKey
    const ask = { repoRoot, pr, scope: agentPanelScope, request: agentPanelRequest, model }
    void requestAgentRun({ ...ask, question: '' }).then((run) => run && upsertAgentRun(run))
  }, [
    agentPanelAutoStart,
    agentPanelScope,
    agentPanelRequest,
    scopeKey,
    repoRoot,
    pr,
    model,
    upsertAgentRun,
  ])
}

function useCurrentRun(props: Props, store: RailStore): AgentRun | undefined {
  const { agentRuns, agentPanelScope } = store
  const { repoRoot } = props
  const prNumber = props.pr.number
  return useMemo(() => {
    if (!agentPanelScope) return undefined
    return agentRuns.find(
      (r) =>
        r.repoRoot === repoRoot && r.prNumber === prNumber && scopesEqual(r.scope, agentPanelScope)
    )
  }, [agentRuns, agentPanelScope, repoRoot, prNumber])
}

/** Findings hidden at once on Dismiss, before the run records it; cleared for another scope. */
function useDismissedIds(scope: AgentScope | null) {
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set())
  const scopeKey = scopeKeyOf(scope)
  const [shownScopeKey, setShownScopeKey] = useState(scopeKey)
  if (shownScopeKey !== scopeKey) {
    setShownScopeKey(scopeKey)
    setDismissedIds(new Set())
  }
  return { dismissedIds, setDismissedIds }
}

type Dismissed = ReturnType<typeof useDismissedIds>

interface FindingContext {
  props: Props
  store: RailStore
  dismissed: Dismissed
  run: AgentRun
}

/** Hides the finding at once, then records the dismissal with the run. */
function dismissFindingInRail(ctx: FindingContext, finding: AgentFinding): void {
  const { props, run } = ctx
  ctx.dismissed.setDismissedIds((prev) => new Set(prev).add(finding.id))
  const markDismissed = (f: AgentFinding) =>
    choose(f.id === finding.id, { ...f, dismissed: true }, f)
  reviewAgentAPI
    .dismiss({
      repoRoot: props.repoRoot,
      prNumber: props.pr.number,
      headSHA: props.pr.headSHA,
      runId: run.id,
      findingId: finding.id,
    })
    .then(() => ctx.store.upsertAgentRun({ ...run, findings: run.findings.map(markDismissed) }))
    .catch(() => {
      // Best-effort: the finding stays hidden locally even if the write fails.
    })
}

/** Opens the comment composer on the finding's lines, pre-filled with it. */
function postAsComment(store: RailStore, finding: AgentFinding): void {
  store.requestComposer({
    path: finding.path,
    side: finding.side,
    line: finding.endLine,
    startLine: choose(finding.startLine !== finding.endLine, finding.startLine, null),
    body: `${finding.title}\n\n${finding.body}`,
    fromFindingId: finding.id,
  })
}

function shownFindings(ctx: FindingContext | null): AgentFinding[] {
  if (!ctx) return []
  const { dismissedIds } = ctx.dismissed
  return ctx.run.findings.filter((f) => !f.dismissed && !dismissedIds.has(f.id))
}

function RunningState({ run, label }: { run: AgentRun; label: string }) {
  return (
    <div className="ap-run">
      <h5>
        <span className="ap-spin-wrap" aria-hidden="true">
          <Loader2 />
        </span>
        {choose(run.request === 'explain', 'Explaining ', 'Reviewing ')}
        {label}
      </h5>
      <RunningNote key={run.id} activity={run.activity} startedAt={run.startedAt} />
      <div className="ap-actions-row">
        <Button size="sm" onClick={() => void reviewAgentAPI.cancel(run.id)}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

function findingsHeading(run: AgentRun, shownCount: number, label: string): string {
  if (run.request === 'explain') return `Explanation · ${label}`
  return `${shownCount} findings · ${label}`
}

function Walkthrough({ run }: { run: AgentRun }) {
  if (run.walkthrough.length === 0) return null
  return (
    <div className="ap-walkthrough">
      {run.walkthrough.map((w) => (
        <p key={w.chapter} className="ap-note">
          <b>{w.chapter}</b> {w.text}
        </p>
      ))}
    </div>
  )
}

function FinishedState({ ctx, label }: { ctx: FindingContext; label: string }) {
  const { run } = ctx
  return (
    <div className="ap-run">
      <h5>{findingsHeading(run, shownFindings(ctx).length, label)}</h5>
      {run.summary && <RichContent>{run.summary}</RichContent>}
      {ctx.store.agentPanelScope?.kind === 'pr' && <Walkthrough run={run} />}
      <p className="ap-note">
        Agent notes stay private until you post one as your comment. If the lines change,
        they&apos;re marked stale.
      </p>
      <div className="ap-actions-row">
        <Button size="sm" onClick={ctx.props.onAsk}>
          Ask again
        </Button>
      </div>
    </div>
  )
}

function FailedState({ run, onRetry }: { run: AgentRun; onRetry: () => void }) {
  return (
    <div className="ap-run">
      <p className="ap-note ap-error">{run.error ?? 'The agent could not finish.'}</p>
      <div className="ap-actions-row">
        <Button size="sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    </div>
  )
}

/** Where the agent's run stands: running, finished or failed. Nothing before a run. */
function RunState({ ctx }: { ctx: FindingContext | null }) {
  if (!ctx) return null
  const label = scopeLabel(ctx.run.scope)
  if (ctx.run.status === 'running') return <RunningState run={ctx.run} label={label} />
  if (ctx.run.status === 'done') return <FinishedState ctx={ctx} label={label} />
  return <FailedState run={ctx.run} onRetry={ctx.props.onAsk} />
}

/** One card in the rail: who wrote it, whether it blocks, where it is and what it says. */
interface Note {
  id: string
  lane: Lane
  state: StateTagState
  tag: string
  location: string
  title: string
  finding: AgentFinding | null
}

function noteLocation(path: string, startLine: number, endLine: number): string {
  const lines = choose(startLine === endLine, `${startLine}`, `${startLine}–${endLine}`)
  return `${fileName(path)}:${lines}`
}

function firstLine(text: string): string {
  return text.split('\n')[0]
}

function draftNote(draft: DraftComment): Note {
  return {
    id: `you:${draft.id}`,
    lane: 'you',
    state: 'neutral',
    tag: 'Draft',
    location: noteLocation(draft.path, draft.startLine ?? draft.line, draft.line),
    title: firstLine(draft.body),
    finding: null,
  }
}

function threadNote(thread: Thread): Note {
  return {
    id: `people:${thread.id}`,
    lane: 'people',
    state: choose<StateTagState>(thread.resolved, 'neutral', 'attention'),
    tag: choose(thread.resolved, 'Resolved', 'Unresolved'),
    location: noteLocation(thread.path, thread.startLine ?? thread.line, thread.line),
    title: firstLine(thread.comments[0]?.body ?? ''),
    finding: null,
  }
}

function findingNote(finding: AgentFinding): Note {
  return {
    id: `agent:${finding.id}`,
    lane: 'agent',
    state: findingState(finding.severity),
    tag: findingLabel(finding.severity),
    location: noteLocation(finding.path, finding.startLine, finding.endLine),
    title: finding.title,
    finding,
  }
}

/** Your drafts, the agent's findings and teammates' threads, in that order. */
function useNotes(ctx: FindingContext | null): Note[] {
  const { drafts, threads } = usePrReviewStore(
    useShallow((s) => ({ drafts: s.drafts, threads: s.threads }))
  )
  return [
    ...drafts.map(draftNote),
    ...shownFindings(ctx).map(findingNote),
    ...Object.values(threads).flat().map(threadNote),
  ]
}

type LaneFilter = Lane | 'all'

const LANE_FILTERS: { value: LaneFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'you', label: 'You' },
  { value: 'agent', label: 'Agent' },
  { value: 'people', label: 'People' },
]

function inLane(note: Note, filter: LaneFilter): boolean {
  return filter === 'all' || note.lane === filter
}

function LaneChips(props: {
  notes: Note[]
  filter: LaneFilter
  onFilter: (f: LaneFilter) => void
}) {
  return (
    <div className="ap-filters" role="group" aria-label="Show notes by">
      {LANE_FILTERS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          className="ap-chip"
          aria-pressed={props.filter === value}
          onClick={() => props.onFilter(value)}
        >
          {value !== 'all' && <span className="ap-dot" data-lane={value} aria-hidden="true" />}
          {label} {props.notes.filter((note) => inLane(note, value)).length}
        </button>
      ))}
    </div>
  )
}

function FindingActions({ ctx, finding }: { ctx: FindingContext; finding: AgentFinding }) {
  return (
    <div className="ap-acts">
      <Button size="sm" onClick={() => postAsComment(ctx.store, finding)}>
        Post as my comment
      </Button>
      <Button size="sm" variant="ghost" onClick={() => dismissFindingInRail(ctx, finding)}>
        Dismiss
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => void reviewAgentAPI.openTerminal(ctx.run.id)}
      >
        Ask follow-up
      </Button>
    </div>
  )
}

function NoteCard({ note, ctx }: { note: Note; ctx: FindingContext | null }) {
  return (
    <li className="ap-card" data-lane={note.lane}>
      <div className="ap-card-head">
        <StateTag state={note.state} label={note.tag} />
        <span className="ap-loc">{note.location}</span>
      </div>
      <div className="ap-card-title">{note.title}</div>
      {note.finding && ctx && <FindingActions ctx={ctx} finding={note.finding} />}
    </li>
  )
}

function NoteList({ ctx }: { ctx: FindingContext | null }) {
  const notes = useNotes(ctx)
  const [filter, setFilter] = useState<LaneFilter>('all')
  return (
    <>
      <LaneChips notes={notes} filter={filter} onFilter={setFilter} />
      <ul className="ap-cards">
        {notes
          .filter((note) => inLane(note, filter))
          .map((note) => (
            <NoteCard key={note.id} note={note} ctx={ctx} />
          ))}
      </ul>
    </>
  )
}

/** The review's Notes rail: the agent's run, then every note on the PR, filtered by who wrote it. */
export function NotesRail(props: Props) {
  const store = useRailStore()
  useAutoStart(props, store)
  const run = useCurrentRun(props, store)
  const dismissed = useDismissedIds(store.agentPanelScope)
  if (!store.agentPanelScope) return null
  const ctx = run ? { props, store, dismissed, run } : null
  return (
    <aside className="ap-panel" aria-label="Notes">
      <RunState ctx={ctx} />
      <NoteList ctx={ctx} />
    </aside>
  )
}
