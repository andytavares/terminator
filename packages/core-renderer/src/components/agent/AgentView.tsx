import React, { useEffect, useRef, useState } from 'react'
import {
  Brain,
  Code,
  FilePlus,
  FileText,
  FolderInput,
  Globe,
  Pencil,
  Search,
  SquareTerminal,
  ToggleLeft,
  Trash2,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import {
  Button,
  Checkbox,
  Chip,
  DiffSurface,
  IconButton,
  Markdown,
  ToolCard,
} from '@terminator/extension-ui'
import { plural } from '@terminator/extension-sdk/plain'
import type { AgentPermissionAsk } from '@terminator/extension-sdk'
import { useSessionStore } from '../../stores/session.store'
import {
  diffLinesOf,
  inputSummary,
  relativeTo,
  splitTurns,
  toolLabel,
  toolStatus,
  type TranscriptEntry,
  type Turn,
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
import { useAgentTranscript, useBabysit, type AgentAsk } from './use-agent-transcript'
import { QuestionsBand } from './QuestionsBand'
import { ChatFolders, ChatGreeting } from './ChatContext'
import { AgentMarkdown } from './AgentMarkdown'
import { openLinkExternally } from '../home/thread-actions'
import { recordUse } from '../../usage/record'
import { shortDuration } from './duration'
import { WorkingSign } from './working-sign'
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

/** One line per tool call, which unfolds to its output. */
function ToolStep({ tool, cwd }: { tool: ToolEntry; cwd: string }): React.JSX.Element {
  const Icon = KIND_ICON[tool.toolKind ?? ''] ?? Wrench
  const { title, detail } = toolLabel(tool, cwd)
  return (
    <ToolCard
      icon={<Icon />}
      title={title}
      detail={detail}
      status={toolStatus(tool.status)}
      folded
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

function PlanList({ plan }: { plan: NonNullable<Transcript['plan']> }): React.JSX.Element {
  return (
    <ul className="agent-plan" aria-label="Plan">
      {plan.map((item, i) => (
        <li key={i} className={`agent-plan__item agent-plan__item--${item.status}`}>
          <Markdown inline fetchesNothing onOpenLink={openLinkExternally}>
            {item.content}
          </Markdown>
        </li>
      ))}
    </ul>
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

/** A message's text as Markdown, or as its raw source while its toggle is pressed. */
function MessageBody({ text }: { text: string }) {
  const [source, setSource] = useState(false)
  return (
    <>
      <IconButton
        className="agent-message__source"
        icon={Code}
        label="Show Markdown source"
        size="sm"
        pressed={source}
        onClick={() => setSource(!source)}
      />
      {source ? text : <AgentMarkdown text={text} />}
    </>
  )
}

function Message({ entry, marks }: { entry: MessageEntry; marks: TranscriptMarks }) {
  const text = shownText(entry)
  const entryIndex = entry.role === 'agent' ? marks.entryIndex.get(entry) : undefined
  const bubble = text && (
    <div className={`agent-message agent-message--${entry.role}`} data-entry-index={entryIndex}>
      <MessageBody text={text} />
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

type TurnPart =
  | { kind: 'message'; key: number; entry: MessageEntry }
  | { kind: 'work'; key: number; tools: ToolEntry[]; startedAt: number | null }

/** A turn cut into its prompt and its parts in order: each message, and each run of tool calls.
 *  A part keeps its key as the turn grows, so a message being read is never drawn again. */
function partsOf(turn: Turn) {
  const [first, ...rest] = turn.entries
  const prompt = isPrompt(first) ? first : null
  const body = prompt ? rest : turn.entries
  const parts: TurnPart[] = []
  body.forEach((entry, key) => {
    const last = parts[parts.length - 1]
    if (entry.kind !== 'tool') parts.push({ kind: 'message', key, entry })
    else if (last?.kind === 'work') last.tools.push(entry)
    else
      parts.push({
        kind: 'work',
        key,
        tools: [entry],
        startedAt: (body[key - 1] ?? prompt)?.at ?? null,
      })
  })
  return { prompt, parts }
}

/** From what came before a run of tool calls to what came after it, or to its last call. */
function workedMsOf(part: Extract<TurnPart, { kind: 'work' }>, next: TurnPart | undefined) {
  if (part.startedAt === null) return null
  const endedAt =
    next?.kind === 'message'
      ? next.entry.at
      : (part.tools[part.tools.length - 1]?.at ?? part.startedAt)
  return endedAt - part.startedAt
}

/** "Worked for 2m 14s · 3 tools", or "Working… · 3 tools" while the turn runs. */
function workLabel(tools: number, live: boolean, workedMs: number | null): string {
  const count = `${tools} ${plural(tools, 'tool')}`
  if (live) return `Working… · ${count}`
  return workedMs === null ? count : `Worked for ${shortDuration(workedMs)} · ${count}`
}

interface WorkRowProps {
  tools: ToolEntry[]
  workedMs: number | null
  /** The last part of the last turn while the agent runs. */
  live: boolean
  /** The turn's last run of tool calls, once the turn has ended. */
  endsTurn: boolean
  updatedAt: number | null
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

/** The tool calls and interim notes of a turn as one row, folded even while the turn runs. It
 *  opens when the turn ended on a failed tool call, and while find has a query; `open` only
 *  changes with that, so a toggle sticks. */
function WorkRow(props: WorkRowProps): React.JSX.Element {
  const { tools } = props
  const stoppedOnFailure =
    props.endsTurn && toolStatus(tools[tools.length - 1]?.status ?? null) === 'failed'
  const icons = [...new Set(tools.map((tool) => KIND_ICON[tool.toolKind ?? ''] ?? Wrench))]
  const label = workLabel(tools.length, props.live, props.workedMs)
  const open = stoppedOnFailure || props.marks.find.query !== ''
  return (
    <details
      className="agent-work"
      aria-label={label}
      open={open}
      onToggle={countOpenWhileLive(props.live)}
    >
      <summary className="agent-work__summary">
        <span>{label}</span>
        {icons.map((Icon, i) => (
          <Icon key={i} aria-hidden="true" />
        ))}
        {props.live && <WorkingSign updatedAt={props.updatedAt} />}
      </summary>
      <div className="agent-work__steps">
        {tools.map((tool) => (
          <ToolStep key={tool.toolCallId} tool={tool} cwd={props.cwd} />
        ))}
      </div>
    </details>
  )
}

interface TurnViewProps {
  turn: Turn
  live: boolean
  updatedAt: number | null
  cwd: string
  marks: TranscriptMarks
}

/** A turn as a chat: the prompt bubble, its messages and folded runs of tool calls in order,
 *  then what it changed. */
function TurnView(props: TurnViewProps) {
  const { turn, cwd, marks, live, updatedAt } = props
  const { prompt, parts } = partsOf(turn)
  return (
    <div className="agent-turn">
      {prompt && (
        <div className="agent-prompt">
          <Message entry={prompt} marks={marks} />
        </div>
      )}
      <TurnParts parts={parts} {...props} />
      {live && parts[parts.length - 1]?.kind !== 'work' && (
        <div className="agent-work__summary">
          <span>Working…</span>
          <WorkingSign updatedAt={updatedAt} />
        </div>
      )}
      {turn.changes.length > 0 && <ChangesCard turn={turn} cwd={cwd} />}
    </div>
  )
}

function TurnParts(props: TurnViewProps & { parts: TurnPart[] }) {
  const { parts, live, updatedAt, cwd, marks } = props
  const lastWork = parts.map((part) => part.kind).lastIndexOf('work')
  return parts.map((part, i) =>
    part.kind === 'message' ? (
      <Message key={part.key} entry={part.entry} marks={marks} />
    ) : (
      <WorkRow
        key={part.key}
        tools={part.tools}
        workedMs={workedMsOf(part, parts[i + 1])}
        live={live && i === parts.length - 1}
        endsTurn={!live && i === lastWork}
        {...{ updatedAt, cwd, marks }}
      />
    )
  )
}

const logRole = { role: 'log', 'aria-live': 'polite', 'aria-label': 'Agent transcript' } as const

interface TranscriptLogProps {
  transcript: Transcript
  running: boolean
  cwd: string
  marks: Omit<TranscriptMarks, 'entryIndex'>
  log: React.RefObject<HTMLDivElement | null>
  onMatchCount: (total: number) => void
}

function TranscriptLog(props: TranscriptLogProps): React.JSX.Element {
  const { transcript, log } = props
  useFindMarks(log, transcript, { find: props.marks.find, onCount: props.onMatchCount })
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
  const { transcript } = props
  const turns = splitTurns(transcript.entries)
  return (
    <div className="agent-view__log-content">
      {turns.map((turn, i) => (
        <TurnView
          key={i}
          turn={turn}
          live={props.running && i === turns.length - 1}
          updatedAt={transcript.updatedAt}
          cwd={props.cwd}
          marks={props.marks}
        />
      ))}
      {transcript.plan && <PlanList plan={transcript.plan} />}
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
  const composer = { sessionId, running, disabled: exited, onShowSource }
  return (
    <section className="agent-view" aria-label="Agent session" onKeyDown={openFindOnKey(controls)}>
      {controls.find && <FindBar find={controls.find} controls={controls} />}
      <WorkLinks sessionId={sessionId} />
      <ChatFolders sessionId={sessionId} />
      <AskBands sessionId={sessionId} asks={asks} />
      <TranscriptLog {...{ transcript, running, cwd, log, marks, onMatchCount }} />
      <CiteLayer log={log} tabId={sessionId} />
      {exited && <p className="agent-view__exited">The agent exited.</p>}
      {transcript.entries.length === 0 && <ChatGreeting sessionId={sessionId} />}
      <Composer
        {...composer}
        usage={transcript.usage ?? undefined}
        commands={transcript.commands}
        actions={<BabysitToggle sessionId={sessionId} />}
      />
    </section>
  )
}
