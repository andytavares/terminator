import { useCallback, useMemo } from 'react'
import type { DraftComment, PrReviewDetail, Thread } from '../../../schemas/pr-review.schema'
import type { AgentFinding, AgentRun } from '../../../schemas/review-agent.schema'
import type { Side } from './types'

type Insights = PrReviewDetail['insights']

export interface GutterChip {
  kind: 'warn'
  label: string
}

/** Who started the thread on a line: the signed-in reviewer, or someone else. */
type ThreadLane = 'you' | 'people'

type ComplexityFunction = NonNullable<Insights>['complexity']['functions'][number]

export interface LookupSource {
  path: string
  fileThreads: Thread[]
  agentRuns: AgentRun[]
  drafts: DraftComment[]
  insights: Insights
  currentUserLogin: string | null
}

export type LineLookups = ReturnType<typeof useLineLookups>

function threadLane(thread: Thread, currentUserLogin: string | null): ThreadLane {
  return thread.comments[0]?.author === currentUserLogin ? 'you' : 'people'
}

/** Every line a thread covers, as "side:line", with the lane of the thread that covers it;
 *  a thread of yours wins a line two threads share. */
function commentedLineLanes(threads: Thread[], currentUserLogin: string | null) {
  const lanes = new Map<string, ThreadLane>()
  for (const thread of threads) {
    const lane = threadLane(thread, currentUserLogin)
    for (let n = thread.startLine ?? thread.line; n <= thread.line; n++) {
      const key = `${thread.side}:${n}`
      if (lanes.get(key) !== 'you') lanes.set(key, lane)
    }
  }
  return lanes
}

/** The file's review threads by line, and the lane of each line they cover. */
function useThreadLookups(fileThreads: Thread[], currentUserLogin: string | null) {
  const commentedLines = useMemo(
    () => commentedLineLanes(fileThreads, currentUserLogin),
    [fileThreads, currentUserLogin]
  )
  const threadLaneAt = useCallback(
    (lineNum: number, side: Side) => commentedLines.get(`${side}:${lineNum}`),
    [commentedLines]
  )
  const threadsForLine = useCallback(
    (lineNum: number, side: Side): Thread[] =>
      fileThreads.filter((t) => t.line === lineNum && t.side === side),
    [fileThreads]
  )
  return { threadLaneAt, threadsForLine }
}

/** Open findings from finished agent runs on this file, by the line they end on. */
function useFindingLookup(agentRuns: AgentRun[], path: string) {
  const fileFindings = useMemo(
    () =>
      agentRuns
        .filter((r) => r.status === 'done')
        .flatMap((r) => r.findings)
        .filter((f) => !f.dismissed && f.path === path),
    [agentRuns, path]
  )
  return useCallback(
    (lineNum: number, side: Side): AgentFinding[] =>
      fileFindings.filter((f) => f.side === side && f.endLine === lineNum),
    [fileFindings]
  )
}

/** Pending draft comments on this file, by line. */
function useDraftLookup(drafts: DraftComment[], path: string) {
  return useCallback(
    (lineNum: number, side: Side) =>
      drafts.filter((d) => d.path === path && d.line === lineNum && d.side === side),
    [drafts, path]
  )
}

/** The functions in this file that gained branches, each once. */
function risingFunctions(insights: Insights, path: string): ComplexityFunction[] {
  return (insights?.complexity.functions ?? []).filter(
    (fn) => fn.path === path && fn.line != null && fn.branchDelta > 0
  )
}

/** A rising function's branch gain. */
function chipFor(fn: ComplexityFunction): GutterChip {
  return { kind: 'warn', label: `+${fn.branchDelta}` }
}

function chipsFor(insights: Insights, path: string): Map<number, GutterChip> {
  const chips = new Map<number, GutterChip>()
  for (const fn of risingFunctions(insights, path)) {
    if (!chips.has(fn.line!)) chips.set(fn.line!, chipFor(fn))
  }
  return chips
}

/** The complexity chip for each line, one object per line so memoised rows see the same prop. */
function useChips(insights: Insights, path: string) {
  const chipsByLine = useMemo(() => chipsFor(insights, path), [insights, path])
  return { chipsByLine }
}

/** What each line of the diff carries: threads, agent findings, drafts and its chip. */
export function useLineLookups(source: LookupSource) {
  const { path } = source
  const threadLookups = useThreadLookups(source.fileThreads, source.currentUserLogin)
  const findingsForLine = useFindingLookup(source.agentRuns, path)
  const draftsForLine = useDraftLookup(source.drafts, path)
  const chips = useChips(source.insights, path)
  return { ...threadLookups, findingsForLine, draftsForLine, ...chips }
}
