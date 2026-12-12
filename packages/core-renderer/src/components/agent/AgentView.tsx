import React, { useEffect, useRef, useState } from 'react'
import {
  Brain,
  Check,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleDot,
  CircleStop,
  CircleX,
  Code,
  Copy,
  FilePlus,
  FileText,
  FolderInput,
  Globe,
  LoaderCircle,
  Pencil,
  Search,
  SquareTerminal,
  ToggleLeft,
  Trash2,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { Button, Checkbox, Chip, DiffSurface, Markdown, ToolCard } from '@terminator/extension-ui'
import { plural } from '@terminator/extension-sdk/plain'
import type { AgentPermissionAsk } from '@terminator/extension-sdk'
import { useSessionStore } from '../../stores/session.store'
import {
  diffLinesOf,
  environmentStep,
  inputSummary,
  relativeTo,
  splitTurns,
  toolLabel,
  toolStatus,
  turnState,
  type TranscriptEntry,
  type Turn,
  type TurnState,
  type ToolEntry,
  type Transcript,
} from './fold-updates'
import { CitationChip, Composer, SessionChip } from './Composer'
import { CiteLayer } from './cite'
import { JumpToLatest, useAtLatest } from './follow-latest'
import { splitAttachedContext } from './attached-context'
import {
  FindBar,
  noFind,
  shownText,
  useFind,
  useFindMarks,
  type FindControls,
  type FindState,
} from './find'
import {
  useAgentTranscript,
  useBabysit,
  type AgentAsk,
  type AgentExit,
} from './use-agent-transcript'
import { QuestionsBand } from './QuestionsBand'
import { ChatFolders, ChatGreeting } from './ChatContext'
import { AgentMarkdown } from './AgentMarkdown'
import { openLinkExternally } from '../home/thread-actions'
import { recordUse } from '../../usage/record'
import { shortDuration } from './duration'
import { WorkingSign } from './working-sign'
import { useNow } from '../session/useNow'
import { ResumeButton } from '../session/ResumeButton'
import { useSessionFacts } from '../session/useSessionFacts'
import { resumeSession } from '../../terminal/start-session'
import './AgentView.css'
import { useWorkThreads } from '../home/useWorkThreads'
import { OutputChips, useTaskOutputs } from '../home/ThreadLinks'
import type { WorkThread } from '../../home/work-threads'

function AskBand({
  ask,
  onAnswer,
}: {
  ask: AgentPermissionAsk
  onAnswer: (optionId: string) => void
}) {
  const detail = inputSummary(ask.rawInput)
  return (
    <div role="group" aria-label={ask.title} className="agent-ask">
      <div className="agent-ask__what">
        <strong>{ask.title}</strong>
        {detail && <code className="agent-ask__detail">{detail}</code>}
      </div>
      <div className="agent-ask__options">
        {ask.options.map((option) => (
          <Button
            key={option.optionId}
            variant={option.kind.startsWith('allow') ? 'primary' : 'secondary'}
            onClick={() => onAnswer(option.optionId)}
          >
            {option.name}
          </Button>
        ))}
      </div>
    </div>
  )
}

type DiffEntry = Extract<ToolEntry['output'][number], { kind: 'diff' }>

/** One file's change, named by its path for assistive tech as the summary shows it.
 *  An edit starts open; a new file starts folded, because every line of it is added. */
function DiffOutput({ diff, cwd }: { diff: DiffEntry; cwd: string }): React.JSX.Element {
  const path = relativeTo(cwd, diff.path)
  const lines = diffLinesOf(diff)
  const isNewFile = diff.oldText === null
  const Icon = isNewFile ? FilePlus : Pencil
  return (
    <details className="agent-diff" aria-label={path} open={!isNewFile}>
      <summary>
        <Icon size={12} aria-hidden="true" />
        <span className="agent-diff__path">{path}</span>
        <span className="agent-changes__added">{`+${lines.filter((line) => line.type === 'add').length}`}</span>
        <span className="agent-changes__removed">{`−${lines.filter((line) => line.type === 'remove').length}`}</span>
      </summary>
      <DiffSurface hunks={[{ header: '', lines }]} density="compact" />
    </details>
  )
}

const KIND_ICON: Record<string, LucideIcon> = {
  execute: SquareTerminal,
  search: Search,
  read: FileText,
  edit: Pencil,
  delete: Trash2,
  move: FolderInput,
  fetch: Globe,
  think: Brain,
  switch_mode: ToggleLeft,
}

/** Several one-line outputs, such as the tools a search found, read best as items. */
function OutputItems({ texts }: { texts: string[] }): React.JSX.Element {
  return (
    <ul className="agent-tool-items" aria-label="Output">
      {texts.map((text, i) => (
        <li key={i}>
          <Chip>{text}</Chip>
        </li>
      ))}
    </ul>
  )
}

/** A tool's text as a folding preview, or as items; its diffs show in the turn's changes card. */
function toolOutput(tool: ToolEntry) {
  const texts = tool.output.flatMap((out) => (out.kind === 'text' ? [out.text] : []))
  // A command's output is text, however short its lines.
  const asItems =
    tool.toolKind !== 'execute' &&
    texts.length > 1 &&
    texts.every((text) => !text.trim().includes('\n'))
  if (asItems) return { children: <OutputItems texts={texts} /> }
  return { preview: texts.length > 0 ? texts.join('\n') : undefined }
}

/** A step's verb and what it worked on; an environment tool reads in the operator's words. */
function stepWords(tool: ToolEntry, cwd: string): { title: string; detail: string | null } {
  const environment = environmentStep(tool)
  if (environment) return { title: environment.verb, detail: environment.subject }
  return toolLabel(tool, cwd)
}

/** "Read src/server.ts": a step as one phrase, for the turn's state line. */
function stepName(tool: ToolEntry, cwd: string): string {
  const { title, detail } = stepWords(tool, cwd)
  return detail === null ? title : `${title} ${detail}`
}

/** One quiet line per tool call, which unfolds to its output. */
function ToolStep({ tool, cwd }: { tool: ToolEntry; cwd: string }): React.JSX.Element {
  const Icon = KIND_ICON[tool.toolKind ?? ''] ?? Wrench
  const { title, detail } = stepWords(tool, cwd)
  const failed = environmentStep(tool)?.failed === true
  return (
    <ToolCard
      icon={<Icon />}
      title={title}
      detail={detail}
      status={failed ? 'failed' : toolStatus(tool.status)}
      folded
      density="row"
      {...toolOutput(tool)}
    />
  )
}

/** Each diff the turn's tools made, in the order they ran. */
const diffsOf = (turn: Turn): DiffEntry[] =>
  turn.entries.flatMap((entry) =>
    entry.kind === 'tool' ? entry.output.filter((out): out is DiffEntry => out.kind === 'diff') : []
  )

/** "2 changed files +3 −2": how much the turn changed. */
function ChangesHead({ turn }: { turn: Turn }): React.JSX.Element {
  const files = turn.changes.length
  const added = turn.changes.reduce((sum, file) => sum + file.added, 0)
  const removed = turn.changes.reduce((sum, file) => sum + file.removed, 0)
  return (
    <p className="agent-changes__head">
      <span className="agent-changes__count">{`${files} changed ${plural(files, 'file')}`}</span>
      <span className="agent-changes__added">{`+${added}`}</span>
      <span className="agent-changes__removed">{`−${removed}`}</span>
    </p>
  )
}

/** The files a turn changed, one row each, and its diffs behind Show diff. */
function ChangesCard({ turn, cwd }: { turn: Turn; cwd: string }): React.JSX.Element {
  return (
    <div role="group" aria-label="Changed in this turn" className="agent-changes">
      <ChangesHead turn={turn} />
      <ul>
        {turn.changes.map((file) => (
          <li key={file.path} className="agent-changes__file">
            <span className="agent-changes__path">{relativeTo(cwd, file.path)}</span>
            <span className="agent-changes__added">{`+${file.added}`}</span>
            <span className="agent-changes__removed">{`−${file.removed}`}</span>
          </li>
        ))}
      </ul>
      <details className="agent-changes__diffs" aria-label="Diffs in this turn">
        <summary>Show diff</summary>
        {diffsOf(turn).map((diff, i) => (
          <DiffOutput key={i} diff={diff} cwd={cwd} />
        ))}
      </details>
    </div>
  )
}

const PLAN_ICON: Record<string, LucideIcon> = { completed: Check, in_progress: LoaderCircle }

/** The agent's plan as a checklist, headed by how much of it is done. */
function PlanList({ plan }: { plan: NonNullable<Transcript['plan']> }): React.JSX.Element {
  const done = plan.filter((item) => item.status === 'completed').length
  return (
    <div className="agent-plan">
      <p className="agent-plan__head">
        <span>Plan</span>
        <span>{`${done} of ${plan.length} done`}</span>
      </p>
      <ul className="agent-plan__items" aria-label="Plan">
        {plan.map((item, i) => {
          const Icon = PLAN_ICON[item.status] ?? Circle
          return (
            <li key={i} className={`agent-plan__item agent-plan__item--${item.status}`}>
              <Icon
                aria-hidden="true"
                className={item.status === 'in_progress' ? 'tmui-spin' : undefined}
              />
              <Markdown inline fetchesNothing onOpenLink={openLinkExternally}>
                {item.content}
              </Markdown>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

type MessageEntry = Extract<TranscriptEntry, { kind: 'message' }>

interface TranscriptMarks {
  find: FindState
  /** Each entry's index in the whole transcript, which a citation names. */
  entryIndex: Map<TranscriptEntry, number>
  onShowSource: (quote: string) => void
}

/** What a sent message carried besides its text, as read-only chips. */
function SentContext({ message, marks }: { message: MessageEntry; marks: TranscriptMarks }) {
  const { attached } = splitAttachedContext(message.text)
  if (attached.sessions.length + attached.citations.length === 0) return null
  return (
    <ul className="agent-message-context" aria-label="Sent with this message">
      {attached.sessions.map((context) => (
        <SessionChip key={context.sessionId} context={context} />
      ))}
      {attached.citations.map((citation, i) => (
        <CitationChip key={i} citation={citation} onShowSource={marks.onShowSource} />
      ))}
    </ul>
  )
}

interface MessageProps {
  entry: MessageEntry
  marks: TranscriptMarks
  /** The raw Markdown in place of the rendered reply, while the turn's toggle is pressed. */
  source: boolean
}

function Message({ entry, marks, source }: MessageProps) {
  const text = shownText(entry)
  const entryIndex = entry.role === 'agent' ? marks.entryIndex.get(entry) : undefined
  const bubble = text && (
    <div className={`agent-message agent-message--${entry.role}`} data-entry-index={entryIndex}>
      {source ? text : <AgentMarkdown text={text} />}
    </div>
  )
  if (entry.role !== 'user') return bubble
  return (
    <>
      {bubble}
      <SentContext message={entry} marks={marks} />
    </>
  )
}

const isPrompt = (entry: TranscriptEntry | undefined): entry is MessageEntry =>
  entry?.kind === 'message' && entry.role === 'user'

const isTool = (entry: TranscriptEntry): entry is ToolEntry => entry.kind === 'tool'

/** A tool call or a thought: what folds into a work row. */
type Step = ToolEntry | MessageEntry

interface WorkPart {
  kind: 'work'
  key: number
  steps: Step[]
  startedAt: number | null
  thoughtMs: number
}

type TurnPart = { kind: 'message'; key: number; entry: MessageEntry } | WorkPart

/** A turn cut into its prompt and its parts in order: each message, and each run of steps.
 *  A part keeps its key as the turn grows, so a message being read is never drawn again. */
function partsOf(turn: Turn) {
  const [first, ...rest] = turn.entries
  const prompt = isPrompt(first) ? first : null
  const body = prompt ? rest : turn.entries
  const parts: TurnPart[] = []
  body.forEach((entry, key) => {
    const before = (body[key - 1] ?? prompt)?.at ?? null
    if (entry.kind !== 'tool' && entry.role !== 'thought')
      parts.push({ kind: 'message', key, entry })
    else addStep(parts, entry, { key, before })
  })
  return { prompt, parts }
}

/** Puts a step in the run of steps the parts end with, or starts a run at `key`. */
function addStep(parts: TurnPart[], step: Step, at: { key: number; before: number | null }) {
  const last = parts[parts.length - 1]
  const work: WorkPart =
    last?.kind === 'work'
      ? last
      : { kind: 'work', key: at.key, steps: [], startedAt: at.before, thoughtMs: 0 }
  if (work !== last) parts.push(work)
  work.steps.push(step)
  // A thought arrives as it ends, so it took the time since the entry before it.
  if (step.kind !== 'tool' && at.before !== null) work.thoughtMs += step.at - at.before
}

/** From what came before a run of steps to what came after it, or to its last step. */
function workedMsOf(part: WorkPart, next: TurnPart | undefined) {
  if (part.startedAt === null) return null
  const endedAt =
    next?.kind === 'message'
      ? next.entry.at
      : (part.steps[part.steps.length - 1]?.at ?? part.startedAt)
  return endedAt - part.startedAt
}

/** "6 steps · thought for 9s · 1m 3s"; a running row has no time worked yet. */
function foldLabel(part: WorkPart, workedMs: number | null): string {
  const tools = part.steps.filter(isTool).length
  const thought = part.steps.length > tools
  return [
    tools > 0 ? `${tools} ${plural(tools, 'step')}` : null,
    thought ? `thought for ${shortDuration(part.thoughtMs)}` : null,
    workedMs === null ? null : shortDuration(workedMs),
  ]
    .filter((piece) => piece !== null)
    .join(' · ')
}

interface WorkRowProps {
  part: WorkPart
  workedMs: number | null
  /** The last part of the last turn while the agent runs. */
  live: boolean
  /** The turn's last run of steps, once the turn has ended. */
  endsTurn: boolean
  cwd: string
  marks: TranscriptMarks
}

/** Counts how often someone opens a running turn's row, to learn whether folding it fits. */
const countOpenWhileLive =
  (live: boolean) =>
  (e: React.SyntheticEvent<HTMLDetailsElement>): void => {
    if (live && e.currentTarget.open)
      recordUse('core.agent.work-row.open', 'click', {
        declare: { label: 'Open a running turn', kind: 'control', source: 'core' },
      })
  }

/** A turn's tool calls and thoughts as one fold line, folded even while the turn runs. It
 *  opens when the turn ended on a failed tool call, and while find has a query; `open` only
 *  changes with that, so a toggle sticks. */
function WorkRow(props: WorkRowProps): React.JSX.Element {
  const { steps } = props.part
  const tools = steps.filter(isTool)
  const stoppedOnFailure =
    props.endsTurn && toolStatus(tools[tools.length - 1]?.status ?? null) === 'failed'
  const label = props.live ? foldLabel(props.part, null) : foldLabel(props.part, props.workedMs)
  const open = stoppedOnFailure || props.marks.find.query !== ''
  return (
    <details
      className="agent-work"
      aria-label={label}
      open={open}
      onToggle={countOpenWhileLive(props.live)}
    >
      <summary className="agent-work__summary">
        <ChevronRight aria-hidden="true" className="agent-work__chevron" />
        <span>{label}</span>
      </summary>
      <WorkSteps steps={steps} cwd={props.cwd} />
    </details>
  )
}

/** Each step as a quiet row, and each thought as muted text, in the order they came. */
function WorkSteps({ steps, cwd }: { steps: Step[]; cwd: string }): React.JSX.Element {
  return (
    <div className="agent-work__steps">
      {steps.map((step, i) =>
        isTool(step) ? (
          <ToolStep key={step.toolCallId} tool={step} cwd={cwd} />
        ) : (
          <p key={`thought-${i}`} className="agent-thought">
            {step.text}
          </p>
        )
      )}
    </div>
  )
}

const STATE_ICON: Record<TurnState, LucideIcon> = {
  running: CircleDot,
  'needs-you': CircleAlert,
  done: Check,
  failed: CircleX,
}

interface StateLineProps {
  state: TurnState
  /** Coloured with the state, beside its icon. */
  word?: string
  /** Plain text after the word. */
  text?: string | null
  children?: React.ReactNode
}

/** The turn's state as an icon and a word in the rail's colour, then what it says about it. */
function StateLine({ state, word, text, children }: StateLineProps): React.JSX.Element {
  const Icon = STATE_ICON[state]
  return (
    <div className="agent-turn__state">
      <b className="agent-turn__word">
        <Icon aria-hidden="true" />
        {word}
      </b>
      {text && <span className="agent-turn__now">{text}</span>}
      {children}
    </div>
  )
}

const toolsOf = (turn: Turn): ToolEntry[] => turn.entries.filter(isTool)

/** The step running now: the last tool call, while it has not finished. */
function currentStep(turn: Turn): ToolEntry | null {
  const tools = toolsOf(turn)
  const last = tools[tools.length - 1]
  const status = toolStatus(last?.status ?? null)
  return last && (status === 'in_progress' || status === 'pending') ? last : null
}

interface RunningLineProps {
  turn: Turn
  cwd: string
  updatedAt: number | null
  asking: boolean
}

/** "Running · Read src/server.ts", the working sign, and how long the turn has run. */
function RunningLine({ turn, cwd, updatedAt, asking }: RunningLineProps): React.JSX.Element {
  const now = useNow(CLOCK_MS)
  const step = currentStep(turn)
  const startedAt = isPrompt(turn.entries[0]) ? turn.entries[0].at : null
  return (
    <StateLine state="running" word="Running" text={step && stepName(step, cwd)}>
      <WorkingSign updatedAt={updatedAt} asking={asking} />
      {startedAt !== null && (
        <span className="agent-turn__clock">{shortDuration(Math.max(0, now - startedAt))}</span>
      )}
    </StateLine>
  )
}

const CLOCK_MS = 1_000

/** Writes `text` to the clipboard; a refused write leaves it as it was. */
function copyText(text: string): void {
  navigator.clipboard.writeText(text).catch(() => undefined)
}

/** The agent's last message in the turn: its reply. */
function replyOf(turn: Turn): string | null {
  const replies = turn.entries.filter(
    (entry): entry is MessageEntry => entry.kind === 'message' && entry.role === 'agent'
  )
  return replies[replies.length - 1]?.text ?? null
}

interface DoneLineProps {
  turn: Turn
  source: boolean
  onSource: (source: boolean) => void
}

/** "Done in 1m 3s", then Copy and the Markdown source toggle for the reply. */
function DoneLine({ turn, source, onSource }: DoneLineProps): React.JSX.Element {
  const reply = replyOf(turn)
  const took = turn.workedMs === null ? 'Done' : `Done in ${shortDuration(turn.workedMs)}`
  return (
    <StateLine state="done" text={took}>
      {reply !== null && (
        <span className="agent-turn__actions">
          <Button variant="ghost" size="sm" icon={Copy} onClick={() => copyText(reply)}>
            Copy
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={Code}
            aria-pressed={source}
            onClick={() => onSource(!source)}
          >
            Markdown
          </Button>
        </span>
      )}
    </StateLine>
  )
}

const TAIL_LINES = 20

/** A prompt naming the failed step, with the end of what it printed. */
function fixPrompt(tool: ToolEntry, cwd: string): string {
  const printed = tool.output.flatMap((out) => (out.kind === 'text' ? [out.text] : []))
  const tail = printed.join('\n').trim().split('\n').slice(-TAIL_LINES).join('\n')
  const asked = `${stepName(tool, cwd)} failed. Find the cause and fix it.`
  return tail === '' ? asked : `${asked}\n\n${tail}`
}

interface FailedLineProps {
  turn: Turn
  cwd: string
  sessionId: string
}

/** "Failed · npm run build failed · 36s", and a button that asks the agent to fix it. */
function FailedLine({ turn, cwd, sessionId }: FailedLineProps): React.JSX.Element | null {
  const tools = toolsOf(turn)
  const failed = tools[tools.length - 1]
  if (!failed) return null
  const took = turn.workedMs === null ? '' : ` · ${shortDuration(turn.workedMs)}`
  const ask = (): void =>
    void window.electronAPI.agents.prompt({ sessionId, text: fixPrompt(failed, cwd) })
  return (
    <StateLine state="failed" word="Failed" text={`${stepName(failed, cwd)} failed${took}`}>
      <span className="agent-turn__actions">
        <Button size="sm" onClick={ask}>
          Ask the agent to fix it
        </Button>
      </span>
    </StateLine>
  )
}

interface TurnViewProps {
  turn: Turn
  state: TurnState
  /** The agent's plan, on the session's running turn only. */
  plan: Transcript['plan']
  updatedAt: number | null
  asking: boolean
  sessionId: string
  cwd: string
  marks: TranscriptMarks
}

/** A turn as a chat: the prompt bubble, then on a rail coloured by its state: its messages and
 *  folded runs of steps in order, what it changed, and a line that says how it ended. */
function TurnView(props: TurnViewProps) {
  const { turn, state, cwd, marks } = props
  const { prompt, parts } = partsOf(turn)
  const [source, setSource] = useState(false)
  return (
    <div className="agent-turn">
      {prompt && (
        <div className="agent-prompt">
          <Message entry={prompt} marks={marks} source={false} />
        </div>
      )}
      <div className="agent-turn__body" data-state={state}>
        {state === 'running' && <RunningLine {...props} />}
        {state === 'needs-you' && <StateLine state="needs-you" word="Needs you" />}
        {props.plan && <PlanList plan={props.plan} />}
        <TurnParts parts={parts} source={source} {...props} />
        {turn.changes.length > 0 && <ChangesCard turn={turn} cwd={cwd} />}
        {state === 'done' && <DoneLine turn={turn} source={source} onSource={setSource} />}
        {state === 'failed' && <FailedLine {...props} />}
      </div>
    </div>
  )
}

function TurnParts(props: TurnViewProps & { parts: TurnPart[]; source: boolean }) {
  const { parts, state, cwd, marks } = props
  const live = state === 'running'
  const lastWork = parts.map((part) => part.kind).lastIndexOf('work')
  return parts.map((part, i) =>
    part.kind === 'message' ? (
      <Message key={part.key} entry={part.entry} marks={marks} source={props.source} />
    ) : (
      <WorkRow
        key={part.key}
        part={part}
        workedMs={workedMsOf(part, parts[i + 1])}
        live={live && i === parts.length - 1}
        endsTurn={!live && i === lastWork}
        {...{ cwd, marks }}
      />
    )
  )
}

const logRole = { role: 'log', 'aria-live': 'polite', 'aria-label': 'Agent transcript' } as const

interface TranscriptLogProps {
  transcript: Transcript
  running: boolean
  exited: boolean
  asks: AgentAsk[]
  sessionId: string
  cwd: string
  marks: Omit<TranscriptMarks, 'entryIndex'>
  log: React.RefObject<HTMLDivElement | null>
  onMatchCount: (total: number) => void
}

function TranscriptLog(props: TranscriptLogProps): React.JSX.Element {
  const { transcript, log } = props
  useFindMarks(log, props.marks.find, props.onMatchCount)
  const latest = useAtLatest(log)
  const marks = {
    ...props.marks,
    entryIndex: new Map(transcript.entries.map((entry, i) => [entry, i])),
  }
  return (
    <div className="agent-view__log-frame">
      <div ref={log} {...logRole} className="agent-view__log" onScroll={latest.onScroll}>
        <TranscriptTurns {...props} marks={marks} />
      </div>
      {!latest.atLatest && <JumpToLatest onJump={latest.jumpToLatest} />}
    </div>
  )
}

function TranscriptTurns(
  props: Omit<TranscriptLogProps, 'log' | 'onMatchCount'> & { marks: TranscriptMarks }
) {
  const { transcript, running, exited, asks } = props
  const turns = splitTurns(transcript.entries)
  // A questions ask names no step; turnState reads that as the session's last turn waiting.
  const waits = asks.map((ask) => ('toolCallId' in ask ? { toolCallId: ask.toolCallId } : {}))
  return (
    <div className="agent-view__log-content">
      {turns.map((turn, i) => {
        const last = i === turns.length - 1
        return (
          <TurnView
            key={i}
            turn={turn}
            state={turnState(turn, { running, last, exited, asks: waits })}
            plan={running && last ? transcript.plan : null}
            updatedAt={transcript.updatedAt}
            asking={asks.length > 0}
            sessionId={props.sessionId}
            cwd={props.cwd}
            marks={props.marks}
          />
        )
      })}
    </div>
  )
}

/** Cmd or Ctrl plus F, inside the agent tab only. */
function isFindKey(e: React.KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f'
}

/** A citation chip's click: the find bar opens on the quoted passage. */
const showSourceWith =
  (controls: FindControls) =>
  (quote: string): void => {
    controls.open()
    controls.setQuery(quote)
    recordUse('core.agent.cite-source', 'click')
  }

const openFindOnKey =
  (controls: FindControls) =>
  (e: React.KeyboardEvent): void => {
    if (!isFindKey(e)) return
    e.preventDefault()
    controls.open()
  }

/** Each open ask, as a permission band or a questions card, answered in main. */
function AskBands({ sessionId, asks }: { sessionId: string; asks: AgentAsk[] }) {
  const { agents } = window.electronAPI
  if (asks.length === 0) return null
  return (
    <div className="agent-view__asks">
      {asks.map((ask) =>
        'fields' in ask ? (
          <QuestionsBand
            key={ask.requestId}
            ask={ask}
            onAnswer={(content) =>
              void agents.answerQuestions({ sessionId, requestId: ask.requestId, content })
            }
          />
        ) : (
          <AskBand
            key={ask.requestId}
            ask={ask}
            onAnswer={(optionId) =>
              void agents.answer({ sessionId, requestId: ask.requestId, optionId })
            }
          />
        )
      )}
    </div>
  )
}

const BABYSIT_TOOLTIP =
  "Keep the agent working until this branch's pull request is green and every review comment is handled. It never merges."

/** The toggle shows main's flag: a press asks main, and the change comes back as a push. */
function BabysitToggle({ sessionId }: { sessionId: string }): React.JSX.Element {
  const { on, status } = useBabysit(sessionId)
  const toggle = (next: boolean) =>
    void window.electronAPI.agents.setBabysit({ sessionId, on: next })
  return (
    <div className="agent-babysit">
      <span className="agent-babysit__toggle" data-tooltip={BABYSIT_TOOLTIP}>
        <Checkbox checked={on} label="Babysit PR" onChange={toggle} />
        {/* The checkbox carries the name and the keyboard; the words are a larger click target. */}
        <span aria-hidden="true" onClick={() => toggle(!on)}>
          Babysit PR
        </span>
      </span>
      {status && <span className="agent-babysit__status">{status}</span>}
    </div>
  )
}

function WorkOutputs({ thread }: { thread: WorkThread }): React.JSX.Element {
  return (
    <nav className="agent-view__links" aria-label="Links of this work">
      <OutputChips outputs={useTaskOutputs(thread)} />
    </nav>
  )
}

/** The outputs of the work this session belongs to: its pull requests, pages and ticket. */
function WorkLinks({ sessionId }: { sessionId: string }): React.JSX.Element | null {
  const { allThreads } = useWorkThreads()
  const thread = allThreads.find((t) => t.sessions.some((s) => s.sessionId === sessionId))
  if (!thread) return null
  return <WorkOutputs thread={thread} />
}

/** The transcript as plain text: who said what, and each step taken. */
function transcriptText(entries: TranscriptEntry[]): string {
  return entries
    .flatMap((entry) => {
      if (entry.kind === 'tool')
        return [`- ${[entry.title, entry.detail].filter(Boolean).join(' ')}`]
      if (entry.role === 'thought') return []
      return [entry.role === 'user' ? `You: ${shownText(entry)}` : entry.text]
    })
    .join('\n\n')
}

interface ExitCardProps {
  sessionId: string
  exitCode: number | null
  entries: TranscriptEntry[]
}

/** In the composer's place once the agent exits: why it stopped, and how to carry on. */
function ExitCard({ sessionId, exitCode, entries }: ExitCardProps): React.JSX.Element {
  const facts = useSessionFacts().find((f) => f.sessionId === sessionId)
  const title = exitCode === null ? 'The agent exited' : `The agent exited with code ${exitCode}`
  return (
    <div className="agent-exit">
      <div className="agent-exit__card">
        <CircleStop aria-hidden="true" />
        <div className="agent-exit__text">
          <strong>{title}</strong>
          <small>Its conversation is saved. Resume picks up where it stopped.</small>
        </div>
        <div className="agent-exit__actions">
          <Button icon={Copy} onClick={() => copyText(transcriptText(entries))}>
            Copy transcript
          </Button>
          {facts && <ResumeButton facts={facts} onResume={(f) => void resumeSession(f)} />}
        </div>
      </div>
    </div>
  )
}

export function AgentView({ sessionId }: { sessionId: string }): React.JSX.Element {
  const { transcript, asks, exited } = useAgentTranscript(sessionId)
  const running = useSessionStore((s) => s.sessions.get(sessionId)?.agentTurn === true)
  const cwd = useSessionStore((s) => s.sessions.get(sessionId)?.cwd ?? '')
  const controls = useFind()
  useEffect(() => recordUse('core.agent.view', 'shown'), [sessionId])
  const log = useRef<HTMLDivElement>(null)
  const onShowSource = showSourceWith(controls)
  const marks = { find: controls.find ?? noFind, onShowSource }
  const onMatchCount = controls.setTotal
  const transcriptProps = { transcript, running, asks, sessionId, cwd, log, marks, onMatchCount }
  return (
    <section className="agent-view" aria-label="Agent session" onKeyDown={openFindOnKey(controls)}>
      {controls.find && <FindBar find={controls.find} controls={controls} />}
      <WorkLinks sessionId={sessionId} />
      <ChatFolders sessionId={sessionId} />
      <AskBands sessionId={sessionId} asks={asks} />
      <TranscriptLog {...transcriptProps} exited={exited !== null} />
      <CiteLayer log={log} tabId={sessionId} />
      {transcript.entries.length === 0 && <ChatGreeting sessionId={sessionId} />}
      <ComposerOrExit {...{ sessionId, running, exited, transcript, onShowSource }} />
    </section>
  )
}

interface ComposerOrExitProps {
  sessionId: string
  running: boolean
  exited: AgentExit | null
  transcript: Transcript
  onShowSource: (quote: string) => void
}

/** The composer while the agent runs; the exit card once it has exited. */
function ComposerOrExit(props: ComposerOrExitProps): React.JSX.Element {
  const { sessionId, exited, transcript } = props
  if (exited) {
    return (
      <ExitCard sessionId={sessionId} exitCode={exited.exitCode} entries={transcript.entries} />
    )
  }
  return (
    <Composer
      sessionId={sessionId}
      running={props.running}
      onShowSource={props.onShowSource}
      disabled={false}
      usage={transcript.usage ?? undefined}
      commands={transcript.commands}
      actions={<BabysitToggle sessionId={sessionId} />}
    />
  )
}
