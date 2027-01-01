import React, { useEffect, useId, useRef, useState } from 'react'
import {
  Box,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleSlash,
  CircleStop,
  CircleX,
  Code,
  Copy,
  FilePlus,
  FileText,
  FolderInput,
  Globe,
  LoaderCircle,
  MessagesSquare,
  Pencil,
  Search,
  Shield,
  SquareTerminal,
  ToggleLeft,
  Trash2,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Button, Checkbox, Chip, DiffSurface, Kbd, ToolCard } from '@terminator/extension-ui'
import { plural } from '@terminator/extension-sdk/plain'
import type { AgentPermissionAsk } from '@terminator/extension-sdk'
import { useSessionStore } from '../../stores/session.store'
import { useChatContextStore } from '../../stores/chat-context.store'
import { folderOfProject, useWorkspaceStore } from '../../stores/workspace.store'
import { useEnvironmentsStore } from '../../stores/environments.store'
import { AgentEnvironmentLine } from '../environments/AgentEnvironmentLine'
import { devcontainerFields, environmentSetupPrompt } from './environment-setup-prompt'
import {
  changesOf,
  diffLinesOf,
  environmentStep,
  inputSummary,
  relativeTo,
  splitTurns,
  testResultOf,
  toolLabel,
  toolStatus,
  turnState,
  type EnvironmentStep,
  type ToolStatus,
  type TranscriptEntry,
  type Turn,
  type TurnState,
  type ToolEntry,
  type Transcript,
} from './fold-updates'
import { CitationChip, Composer, FileChip, SessionChip, type ComposerHandle } from './Composer'
import { CiteLayer } from './cite'
import { AgentConfigPickers } from './AgentConfigPickers'
import { JumpToLatest, useAtLatest } from './follow-latest'
import { hasAttachedContext, splitAttachedContext } from './attached-context'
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
import { ContextRail, LineCounts, useWorkspaceName } from './ContextRail'
import { ChatGreeting } from './ChatContext'
import { AgentMarkdown } from './AgentMarkdown'
import { SentImages } from './SentImages'
import { openLinkExternally } from '../home/thread-actions'
import { recordUse } from '../../usage/record'
import { shortDuration } from './duration'
import { QuietSign, WaitingSign } from './working-sign'
import { useNow } from '../session/useNow'
import { ResumeButton } from '../session/ResumeButton'
import { useSessionFacts } from '../session/useSessionFacts'
import { resumeSession } from '../../terminal/start-session'
import { readSessionMessage } from '../../../../core-shared/src/agents/session-message'
import './AgentView.css'
import { useWorkThreads } from '../home/useWorkThreads'
import { pullRequestsOf } from '../home/thread-format'
import { OutputChips, useTaskOutputs } from '../home/ThreadLinks'
import type { WorkThread } from '../../home/work-threads'

type AskOption = AgentPermissionAsk['options'][number]

/** The Terminator tool a call or an ask names, such as `env_reset`, from any server name. */
const environmentToolOf = (title: string): string | null =>
  /__(env_[a-z_]+)$/.exec(title)?.[1] ?? null

interface AskWords {
  title: string
  detail: string | null
  why: string | null
  /** The allow button's label in place of the adapter's "Yes". */
  allow: string | null
}

const allowHostWhy = (workspace: string | null): string =>
  `Every environment of ${workspace ?? 'this workspace'} can send requests there from now on. This always asks, because it widens what the VMs can send out. You can remove it in the workspace's settings, under Extra allowed hosts.`

const RESET_WHY =
  'The VM stops and starts again from .devcontainer. Files in the worktree and in volumes stay. Anything else inside the VM is lost.'

/** What an ask opens, in plain words; the two environment tools that always ask get their own.
 *  `workspace` names the tab's workspace, null when it has none. */
function askWords(ask: AgentPermissionAsk, workspace: string | null): AskWords {
  const detail = inputSummary(ask.rawInput)
  const tool = environmentToolOf(ask.title)
  if (tool === 'env_allow_host') {
    const title = "Let this workspace's environments reach a new host?"
    return { title, detail, why: allowHostWhy(workspace), allow: detail && `Allow ${detail}` }
  }
  if (tool === 'env_reset')
    return { title: 'Reset the environment?', detail: null, why: RESET_WHY, allow: 'Reset' }
  return { title: ask.title, detail, why: null, allow: null }
}

/** The one option ↵ picks and the one Esc picks. */
function askKeys(ask: AgentPermissionAsk) {
  const allow =
    ask.options.find((option) => option.kind === 'allow_once') ??
    ask.options.find((option) => option.kind.startsWith('allow'))
  const reject = ask.options.find((option) => option.kind.startsWith('reject'))
  return { allow, reject }
}

/** 1 to 9 pick the option of that number, ↵ allows and Esc rejects, only while focus is in the
 *  band; a focused button keeps its own ↵. */
const answerOnKey =
  (ask: AgentPermissionAsk, onAnswer: (optionId: string) => void) =>
  (e: React.KeyboardEvent): void => {
    const keys = askKeys(ask)
    const numbered = /^[1-9]$/.test(e.key) ? ask.options[Number(e.key) - 1] : undefined
    const pressed = e.key === 'Escape' ? keys.reject : numbered
    const option =
      e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) ? keys.allow : pressed
    if (option === undefined) return
    e.preventDefault()
    onAnswer(option.optionId)
  }

interface AskBandProps {
  ask: AgentPermissionAsk
  onAnswer: (optionId: string) => void
  /** Whether the band may take focus as it arrives: never from a box that holds text. */
  mayFocus: () => boolean
  /** The name of the tab's workspace, null when it has none. */
  workspace: string | null
}

/** Focuses the element once, as it arrives, when `mayFocus` allows. */
function useFocusOnArrival(mayFocus: () => boolean) {
  const element = useRef<HTMLDivElement>(null)
  // Only on arrival, so an answer typed in the box is never taken as one.
  useEffect(() => {
    if (mayFocus()) element.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return element
}

function AskText({ words }: { words: AskWords }): React.JSX.Element {
  return (
    <>
      <strong className="agent-ask__title">
        <CircleAlert aria-hidden="true" />
        {words.title}
      </strong>
      {words.detail && <pre className="agent-ask__detail">{words.detail}</pre>}
      {words.why && <p className="agent-ask__why">{words.why}</p>}
    </>
  )
}

function AskBand({ ask, onAnswer, mayFocus, workspace }: AskBandProps) {
  const words = askWords(ask, workspace)
  const keys = askKeys(ask)
  const band = useFocusOnArrival(mayFocus)
  return (
    <div
      ref={band}
      role="group"
      aria-label={words.title}
      tabIndex={-1}
      className="agent-ask"
      onKeyDown={answerOnKey(ask, onAnswer)}
    >
      <AskText words={words} />
      <div className="agent-ask__options">
        {ask.options.map((option, i) => (
          <AskButton
            key={option.optionId}
            option={option}
            number={i + 1}
            keys={keys}
            words={words}
            onAnswer={onAnswer}
          />
        ))}
      </div>
    </div>
  )
}

interface AskButtonProps {
  option: AskOption
  /** The key, 1 to 9, that picks it. */
  number: number
  keys: ReturnType<typeof askKeys>
  words: AskWords
  onAnswer: (optionId: string) => void
}

/** Allow is the one primary button, an always-allow option is secondary, reject is quiet. */
function AskButton({ option, number, keys, words, onAnswer }: AskButtonProps) {
  const isAllow = option === keys.allow
  const isReject = option === keys.reject
  const variant = isAllow ? 'primary' : isReject ? 'ghost' : 'secondary'
  return (
    <Button
      variant={variant}
      className={isReject ? 'agent-ask__end' : undefined}
      onClick={() => onAnswer(option.optionId)}
    >
      {number <= 9 && (
        <span aria-hidden="true">
          <Kbd>{number}</Kbd>
        </span>
      )}
      {(isAllow && words.allow) || option.name}
    </Button>
  )
}

type DiffEntry = Extract<ToolEntry['output'][number], { kind: 'diff' }>

interface FileChangeProps {
  file: Turn['changes'][number]
  /** Each edit the turn made to the file, in the order they ran. */
  diffs: DiffEntry[]
  cwd: string
  open: boolean
}

/** One file's row, named by its path for assistive tech, which unfolds to its diffs. `open` only
 *  changes with Open all diffs, so a toggle sticks. */
function FileChange({ file, diffs, cwd, open }: FileChangeProps): React.JSX.Element {
  const path = relativeTo(cwd, file.path)
  const isNewFile = diffs[0]?.oldText === null
  const Icon = isNewFile ? FilePlus : Pencil
  const newSpec = isNewFile && file.path.endsWith(DEVCONTAINER) ? diffs[0].newText : null
  return (
    <>
      <details className="agent-diff" aria-label={path} open={open}>
        <summary>
          <ChevronRight aria-hidden="true" className="agent-diff__chevron" />
          <Icon size={12} aria-hidden="true" />
          <span className="agent-diff__path">{path}</span>
          {isNewFile && <span className="agent-diff__new">New</span>}
          <LineCounts added={file.added} removed={file.removed} />
        </summary>
        {diffs.map((diff, i) => (
          <DiffSurface
            key={i}
            hunks={[{ header: '', lines: diffLinesOf(diff) }]}
            density="compact"
          />
        ))}
      </details>
      {newSpec !== null && <SpecReads text={newSpec} />}
    </>
  )
}

const DEVCONTAINER = '.devcontainer/devcontainer.json'

/** The fields the app reads from a devcontainer.json the agent wrote, and the ones it ignores. */
function SpecReads({ text }: { text: string }): React.JSX.Element | null {
  const label = useId()
  const fields = devcontainerFields(text)
  if (fields === null) return null
  return (
    <div className="agent-diff__reads">
      <span id={label}>Fields the app reads</span>
      <ul aria-labelledby={label}>
        {fields.read.map((field) => (
          <li key={field}>
            <Check aria-hidden="true" />
            {field}
          </li>
        ))}
        {fields.ignored.map((field) => (
          <li key={field}>{`${field} ignored`}</li>
        ))}
      </ul>
    </div>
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

/** Where a turn's steps run, and the step an ask waits on, if any. */
interface StepPlace {
  cwd: string
  /** The tab's worktree, whose environment an environment step ran in. */
  worktree: string | null
  waitingOn: string | null
  /** The step's run of steps is the last of a turn that still runs. */
  live: boolean
}

/** Claude sends each step as pending until it reports progress, so only the step an ask waits
 *  on reads as pending; an unfinished step runs while its turn runs, and was cancelled after. */
function shownStatus(tool: ToolEntry, at: StepPlace): ToolStatus {
  if (tool.toolCallId === at.waitingOn) return 'pending'
  const status = toolStatus(tool.status)
  if (status !== 'pending' && status !== 'in_progress') return status
  return at.live ? 'in_progress' : 'cancelled'
}

const textOf = (tool: ToolEntry): string =>
  tool.output.flatMap((out) => (out.kind === 'text' ? [out.text] : [])).join('\n')

/** "+3 −2" at the end of an edit's row; a step that changed no file shows none. */
function StepCounts({ tool }: { tool: ToolEntry }): React.JSX.Element | null {
  const changes = changesOf([tool])
  if (changes.length === 0) return null
  const added = changes.reduce((sum, file) => sum + file.added, 0)
  const removed = changes.reduce((sum, file) => sum + file.removed, 0)
  return (
    <span className="agent-step__counts">
      <LineCounts added={added} removed={removed} />
    </span>
  )
}

/** One quiet line per tool call, which unfolds to its output. */
function ToolStep({ tool, at }: { tool: ToolEntry; at: StepPlace }): React.JSX.Element {
  const environment = environmentStep(tool)
  const status = shownStatus(tool, at)
  if (environment) {
    const noSpec = isNoSpecStart(tool)
    return <EnvironmentStepRow {...{ step: environment, status, noSpec }} worktree={at.worktree} />
  }
  const Icon = KIND_ICON[tool.toolKind ?? ''] ?? Wrench
  const { title, detail } = toolLabel(tool, at.cwd)
  return (
    <div className="agent-step">
      <ToolCard
        icon={<Icon />}
        title={title}
        detail={detail}
        status={status}
        result={testResultOf(textOf(tool))}
        folded
        density="row"
        {...toolOutput(tool)}
      />
      <StepCounts tool={tool} />
    </div>
  )
}

const TAIL_LINES = 20

/** The last lines of what a step printed. */
const outputTail = (text: string): string => text.trim().split('\n').slice(-TAIL_LINES).join('\n')

// core-main's environment service answers this when the worktree has no devcontainer.json.
const NO_SPEC = 'No .devcontainer/devcontainer.json'

/** A start of the environment that found no spec to start it from. */
const isNoSpecStart = (tool: ToolEntry): boolean =>
  environmentToolOf(tool.title) === 'env_up' &&
  environmentStep(tool)?.output?.includes(NO_SPEC) === true

/** Why a step failed in a word or two: "no spec", "exit 1", or plain "failed". */
function failureWord(step: EnvironmentStep, noSpec: boolean): string {
  if (noSpec) return 'no spec'
  return step.exitCode ? `exit ${step.exitCode}` : 'failed'
}

interface EnvironmentStepRowProps {
  step: EnvironmentStep
  status: ToolStatus
  worktree: string | null
  /** A start that found no devcontainer.json. */
  noSpec: boolean
}

type EnvironmentState = 'waiting' | 'running' | 'cancelled' | 'failed' | 'done'

function environmentState(step: EnvironmentStep, status: ToolStatus): EnvironmentState {
  if (status === 'pending') return 'waiting'
  if (step.failed) return 'failed'
  if (status === 'in_progress') return 'running'
  return status === 'cancelled' ? 'cancelled' : 'done'
}

interface EnvironmentMarkProps {
  step: EnvironmentStep
  state: EnvironmentState
  noSpec: boolean
}

function EnvironmentMark({ step, state, noSpec }: EnvironmentMarkProps): React.JSX.Element {
  const result = testResultOf(step.output ?? '')
  if (state === 'waiting') return <>waiting for you</>
  if (state === 'done' && !result) return <Check role="img" aria-label="Done" />
  const [Icon, words] = {
    running: [LoaderCircle, 'now'],
    cancelled: [CircleSlash, 'cancelled'],
    done: [Check, result],
    failed: [X, failureWord(step, noSpec)],
  }[state] as [LucideIcon, string]
  return (
    <>
      <Icon aria-hidden="true" className={state === 'running' ? 'tmui-spin' : undefined} />
      {words}
    </>
  )
}

/** A step that ran in the worktree's VM: its verb, a VM tag and its mark, folding the end of its
 *  output until pressed or failed; then the hosts the gateway blocked meanwhile. */
function EnvironmentStepRow({ step, status, worktree, noSpec }: EnvironmentStepRowProps) {
  const label = step.subject === null ? step.verb : `${step.verb} ${step.subject}`
  const state = environmentState(step, status)
  return (
    <div className="agent-env-step" data-state={state}>
      <details aria-label={label} open={state === 'failed'}>
        <summary className="agent-env-step__row">
          <Box aria-hidden="true" />
          <span className="agent-env-step__verb">{step.verb}</span>
          {step.subject && <code className="agent-env-step__subject">{step.subject}</code>}
          <span className="agent-env-step__tag">VM</span>
          <span className="agent-env-step__mark">
            <EnvironmentMark step={step} state={state} noSpec={noSpec} />
          </span>
        </summary>
        {step.output && <pre className="agent-env-step__out">{outputTail(step.output)}</pre>}
      </details>
      {step.blocked.length > 0 && <BlockedLine hosts={step.blocked} worktree={worktree} />}
    </div>
  )
}

/** The hosts the gateway blocked during a step, and the panel that lists each request. */
function BlockedLine({ hosts, worktree }: { hosts: string[]; worktree: string | null }) {
  return (
    <p className="agent-env-step__blocked">
      <Shield aria-hidden="true" />
      <span>
        The gateway blocked <code>{hosts.join(', ')}</code> during this run
      </span>
      {worktree !== null && (
        <Button size="sm" onClick={() => useEnvironmentsStore.getState().openPanel(worktree)}>
          Show in panel
        </Button>
      )}
    </p>
  )
}

/** Each diff the turn's tools made, in the order they ran. */
const diffsOf = (turn: Turn): DiffEntry[] =>
  turn.entries.flatMap((entry) =>
    entry.kind === 'tool' ? entry.output.filter((out): out is DiffEntry => out.kind === 'diff') : []
  )

/** "22 files changed +184 −3": how much the turn changed. */
function ChangesTotals({ turn }: { turn: Turn }): React.JSX.Element {
  const files = turn.changes.length
  const added = turn.changes.reduce((sum, file) => sum + file.added, 0)
  const removed = turn.changes.reduce((sum, file) => sum + file.removed, 0)
  return (
    <>
      <span className="agent-changes__count">{`${files} ${plural(files, 'file')} changed`}</span>
      <LineCounts added={added} removed={removed} />
    </>
  )
}

/** "src/a.ts, src/b.ts and 20 more": the first two paths, for the folded card. */
function firstPaths(paths: string[]): string {
  const named = paths.slice(0, 2).join(', ')
  return paths.length > 2 ? `${named} and ${paths.length - 2} more` : named
}

const SHOWN_FILES = 8

/** Whether the card is open and shows every file, and how often Open all diffs was pressed. */
interface ChangesFold {
  open: boolean
  allFiles: boolean
  openAllPresses: number
}

interface ChangesHeadProps {
  turn: Turn
  cwd: string
  fold: ChangesFold
  onFold: (fold: ChangesFold) => void
}

/** The card's one line: its fold toggle with the totals and, folded, the first paths; then
 *  Open all diffs. */
function ChangesHead({ turn, cwd, fold, onFold }: ChangesHeadProps): React.JSX.Element {
  const paths = turn.changes.map((file) => relativeTo(cwd, file.path))
  return (
    <div className="agent-changes__head">
      <button
        type="button"
        className="agent-changes__fold"
        aria-expanded={fold.open}
        onClick={() => onFold({ ...fold, open: !fold.open })}
      >
        <ChevronRight aria-hidden="true" className="agent-changes__chevron" />
        <ChangesTotals turn={turn} />
        {!fold.open && <span className="agent-changes__names">{firstPaths(paths)}</span>}
      </button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() =>
          onFold({ open: true, allFiles: true, openAllPresses: fold.openAllPresses + 1 })
        }
      >
        Open all diffs
      </Button>
    </div>
  )
}

/** The files a turn changed, folded to one line; opened, a row per file with its own diff.
 *  Its fold lives in the turn, so new updates never reset it. */
function ChangesCard({ turn, cwd }: { turn: Turn; cwd: string }): React.JSX.Element {
  const [fold, setFold] = useState<ChangesFold>({
    open: false,
    allFiles: false,
    openAllPresses: 0,
  })
  return (
    <div role="group" aria-label="Changed in this turn" className="agent-changes">
      <ChangesHead turn={turn} cwd={cwd} fold={fold} onFold={setFold} />
      {fold.open && (
        <ChangedFiles
          {...{ turn, cwd, fold }}
          onShowAll={() => setFold({ ...fold, allFiles: true })}
        />
      )}
    </div>
  )
}

interface ChangedFilesProps {
  turn: Turn
  cwd: string
  fold: ChangesFold
  onShowAll: () => void
}

/** Up to eight file rows, then a button for the rest. */
function ChangedFiles({ turn, cwd, fold, onShowAll }: ChangedFilesProps): React.JSX.Element {
  const files = fold.allFiles ? turn.changes : turn.changes.slice(0, SHOWN_FILES)
  const hidden = turn.changes.length - files.length
  const diffs = diffsOf(turn)
  return (
    <>
      <ul className="agent-changes__files" aria-label="Changed files">
        {files.map((file) => (
          // A new key per press remounts each row open, so a row folded by hand opens again.
          <li key={`${file.path}:${fold.openAllPresses}`}>
            <FileChange
              file={file}
              diffs={diffs.filter((diff) => diff.path === file.path)}
              cwd={cwd}
              open={fold.openAllPresses > 0}
            />
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" className="agent-changes__more" onClick={onShowAll}>
          <ChevronDown aria-hidden="true" />
          {`Show ${hidden} more ${plural(hidden, 'file')}`}
        </button>
      )}
    </>
  )
}

type MessageEntry = Extract<TranscriptEntry, { kind: 'message' }>

interface TranscriptMarks {
  find: FindState
  /** Each entry's index in the whole transcript, which a citation names. */
  entryIndex: Map<TranscriptEntry, number>
  onShowSource: (quote: string) => void
}

/** The other session that sent a message. */
function SenderChip({ title }: { title: string }) {
  return (
    <li className="agent-context-chip">
      <Chip icon={<MessagesSquare aria-hidden />}>
        {title}
        <span className="agent-context-chip__meta">sent this message</span>
      </Chip>
    </li>
  )
}

/** What a sent message carried besides its text, as read-only chips. */
function SentContext({ message, marks }: { message: MessageEntry; marks: TranscriptMarks }) {
  const { attached } = splitAttachedContext(message.text)
  const sender = readSessionMessage(message.text)?.from
  if (sender === undefined && !hasAttachedContext(attached)) return null
  return (
    <ul className="agent-message-context" aria-label="Sent with this message">
      {sender !== undefined && <SenderChip title={sender} />}
      {attached.sessions.map((context) => (
        <SessionChip key={context.sessionId} context={context} />
      ))}
      {attached.citations.map((citation, i) => (
        <CitationChip key={i} citation={citation} onShowSource={marks.onShowSource} />
      ))}
      {attached.files.map((file, i) => (
        <FileChip key={i} file={file} meta="file" />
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
      {entry.images && <SentImages images={entry.images} />}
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

/** "6 steps · 2 in the environment · thought for 9s · 1m 3s"; a running row has no time worked
 *  yet. */
function foldLabel(part: WorkPart, workedMs: number | null): string {
  const tools = part.steps.filter(isTool)
  const inEnvironment = tools.filter((tool) => environmentStep(tool) !== null).length
  const thought = part.steps.length > tools.length
  return [
    tools.length > 0 ? `${tools.length} ${plural(tools.length, 'step')}` : null,
    inEnvironment > 0 ? `${inEnvironment} in the environment` : null,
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
  at: Omit<StepPlace, 'live'>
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
  const last = tools[tools.length - 1]
  const stoppedOnFailure =
    props.endsTurn &&
    last !== undefined &&
    (toolStatus(last.status) === 'failed' || environmentStep(last)?.failed === true)
  const label = props.live ? foldLabel(props.part, null) : foldLabel(props.part, props.workedMs)
  const asked = tools.some((tool) => tool.toolCallId === props.at.waitingOn)
  const open = stoppedOnFailure || asked || props.marks.find.query !== ''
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
      <WorkSteps steps={steps} at={{ ...props.at, live: props.live }} />
    </details>
  )
}

/** Each step as a quiet row, and each thought as muted text, in the order they came. */
function WorkSteps({ steps, at }: { steps: Step[]; at: StepPlace }): React.JSX.Element {
  return (
    <div className="agent-work__steps">
      {steps.map((step, i) =>
        isTool(step) ? (
          <ToolStep key={step.toolCallId} tool={step} at={at} />
        ) : (
          <p key={`thought-${i}`} className="agent-thought">
            {step.text}
          </p>
        )
      )}
    </div>
  )
}

/** The states a turn says itself; the running bar says the running one. */
type SaidState = Exclude<TurnState, 'running'>

const STATE_ICON: Record<SaidState, LucideIcon> = {
  'needs-you': CircleAlert,
  done: Check,
  failed: CircleX,
}

interface StateLineProps {
  state: SaidState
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

/** What the running step does: a command's own text, else "Read src/server.ts". */
const nowDoing = (step: ToolEntry, cwd: string): string =>
  step.toolKind === 'execute' && step.detail !== null ? step.detail : stepName(step, cwd)

/** The latest of the times that are known. */
function latestOf(...times: Array<number | null | undefined>): number | null {
  const known = times.filter((at) => typeof at === 'number')
  return known.length === 0 ? null : Math.max(...known)
}

interface RunningBarProps {
  sessionId: string
  transcript: Transcript
  answeredAt: number | null
  cwd: string
}

/** The step running now, the steps taken, and since when the agent works and shows nothing new. */
function useRunningWork({ sessionId, transcript, answeredAt }: Omit<RunningBarProps, 'cwd'>) {
  const turnStartedAt = useSessionStore((s) => s.sessions.get(sessionId)?.agentTurnStartedAt)
  const turn = lastTurnOf(transcript.entries)
  const [first] = turn.entries
  // A steered message restarts the count, and so does a turn the agent starts on its own.
  const startedAt = latestOf(isPrompt(first) ? first.at : null, turnStartedAt)
  return {
    step: currentStep(turn),
    steps: toolsOf(turn).filter((tool) => tool.at >= (startedAt ?? 0)).length,
    startedAt,
    quietSince: latestOf(transcript.updatedAt, turnStartedAt, answeredAt),
  }
}

/** Docked above the composer while the agent works: what it does now, how many steps it took, and
 *  for how long. The log scrolls and this does not, so a long turn never looks frozen. */
function RunningBar({ cwd, ...session }: RunningBarProps): React.JSX.Element {
  const { step, steps, startedAt, quietSince } = useRunningWork(session)
  return (
    <div className="agent-running" role="group" aria-label="Agent status">
      <div className="agent-running__bar">
        <b className="agent-running__word">
          <LoaderCircle role="img" aria-label="Still working" className="tmui-spin" />
          Running
        </b>
        {step && <span className="agent-turn__now">{nowDoing(step, cwd)}</span>}
        <span className="agent-running__facts">
          <QuietSign since={quietSince} />
          {steps > 0 && <span>{`${steps} ${plural(steps, 'step')}`}</span>}
          {startedAt !== null && <Clock since={startedAt} />}
        </span>
      </div>
    </div>
  )
}

function Clock({ since }: { since: number }): React.JSX.Element {
  const now = useNow(CLOCK_MS)
  return <span className="agent-running__clock">{shortDuration(Math.max(0, now - since))}</span>
}

function lastTurnOf(entries: TranscriptEntry[]): Turn {
  const turns = splitTurns(entries)
  return turns[turns.length - 1] ?? { entries: [], changes: [], workedMs: null }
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

/** A prompt naming the failed step, with the end of what it printed. */
function fixPrompt(tool: ToolEntry, cwd: string): string {
  const printed = tool.output.flatMap((out) => (out.kind === 'text' ? [out.text] : []))
  const tail = outputTail(printed.join('\n'))
  const asked = `${stepName(tool, cwd)} failed. Find the cause and fix it.`
  return tail === '' ? asked : `${asked}\n\n${tail}`
}

interface FailedLineProps {
  turn: Turn
  cwd: string
  onFill: (text: string) => void
}

/** "Failed · npm run build failed · 36s", and a button that puts a fix prompt in the box. */
function FailedLine({ turn, cwd, onFill }: FailedLineProps): React.JSX.Element | null {
  const tools = toolsOf(turn)
  const failed = tools[tools.length - 1]
  if (!failed) return null
  const took = turn.workedMs === null ? '' : ` · ${shortDuration(turn.workedMs)}`
  const ask = (): void => onFill(fixPrompt(failed, cwd))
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

/** What the agent waits for, after "Needs you". */
function waitingFor(ask: AgentAsk): string | null {
  if ('fields' in ask) return 'to answer its questions'
  const tool = environmentToolOf(ask.title)
  if (tool === 'env_allow_host') return 'to let the environment reach a host'
  if (tool === 'env_reset') return 'to reset the environment'
  return ask.kind === 'execute' ? 'to run a command' : null
}

/** The open ask on this turn: one on a step of it, or a questions ask, which names no step. */
function askOf(turn: Turn, asks: AgentAsk[]): AgentAsk | undefined {
  const tools = toolsOf(turn)
  return asks.find((ask) =>
    'toolCallId' in ask ? tools.some((tool) => tool.toolCallId === ask.toolCallId) : true
  )
}

/** "Needs you · to run a command · waiting 3m": since the step it asks about, or the last update. */
function NeedsYouLine({
  turn,
  asks,
  updatedAt,
}: Pick<TurnViewProps, 'turn' | 'asks' | 'updatedAt'>) {
  const ask = askOf(turn, asks)
  const step =
    ask && 'toolCallId' in ask
      ? toolsOf(turn).find((t) => t.toolCallId === ask.toolCallId)
      : undefined
  return (
    <StateLine state="needs-you" word="Needs you" text={ask && waitingFor(ask)}>
      <WaitingSign since={step?.at ?? updatedAt} />
    </StateLine>
  )
}

/** Whether the turn tried to start an environment and found no spec to start it from. */
const foundNoSpec = (turn: Turn): boolean => toolsOf(turn).some(isNoSpecStart)

const SETUP_GUIDE =
  'https://github.com/andytavares/terminator/blob/main/docs/user-guide/USER-GUIDE.md#environments'

/** After a start that found no spec: what an environment is, and the prompt that sets one up. */
function SetupOffer({ onFill }: { onFill: (text: string) => void }): React.JSX.Element {
  const title = 'This worktree has no environment yet'
  return (
    <div role="group" aria-label={title} className="agent-offer">
      <strong className="agent-offer__title">
        <Box aria-hidden="true" />
        {title}
      </strong>
      <p>
        An environment is a Linux VM for this worktree, with its own egress gateway. The agent can
        write <code>.devcontainer/devcontainer.json</code> from your code, then start it to check
        the file works.
      </p>
      <span>
        <Button variant="primary" onClick={() => onFill(environmentSetupPrompt())}>
          Set up an environment
        </Button>
        <Button variant="ghost" onClick={() => openLinkExternally(SETUP_GUIDE)}>
          Read the setup guide
        </Button>
      </span>
    </div>
  )
}

interface TurnViewProps {
  turn: Turn
  state: TurnState
  updatedAt: number | null
  asks: AgentAsk[]
  cwd: string
  worktree: string | null
  marks: TranscriptMarks
  /** Puts text in the composer without sending it. */
  onFill: (text: string) => void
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
        {state === 'needs-you' && <NeedsYouLine {...props} />}
        <TurnParts parts={parts} source={source} {...props} />
        {turn.changes.length > 0 && <ChangesCard turn={turn} cwd={cwd} />}
        {foundNoSpec(turn) && <SetupOffer onFill={props.onFill} />}
        {state === 'done' && <DoneLine turn={turn} source={source} onSource={setSource} />}
        {state === 'failed' && <FailedLine {...props} />}
      </div>
    </div>
  )
}

function TurnParts(props: TurnViewProps & { parts: TurnPart[]; source: boolean }) {
  const { parts, state, marks } = props
  // A turn that waits on an ask has not ended: it goes on once answered.
  const live = state === 'running' || state === 'needs-you'
  const lastWork = parts.map((part) => part.kind).lastIndexOf('work')
  const ask = state === 'needs-you' ? askOf(props.turn, props.asks) : undefined
  const waitingOn = ask && 'toolCallId' in ask ? ask.toolCallId : null
  const at = { cwd: props.cwd, worktree: props.worktree, waitingOn }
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
        {...{ at, marks }}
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
  cwd: string
  worktree: string | null
  onFill: (text: string) => void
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
            updatedAt={transcript.updatedAt}
            asks={asks}
            cwd={props.cwd}
            worktree={props.worktree}
            marks={props.marks}
            onFill={props.onFill}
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

interface AskDockProps {
  sessionId: string
  asks: AgentAsk[]
  mayFocus: () => boolean
}

/** Each open ask, as a permission band or a questions card, docked above the composer and
 *  answered in main. */
function AskDock({ sessionId, asks, mayFocus }: AskDockProps) {
  const { agents } = window.electronAPI
  const workspace = useWorkspaceName(sessionId)
  return (
    <div className="agent-view__dock">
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
            mayFocus={mayFocus}
            workspace={workspace}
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

/** The work thread this session belongs to, if any. */
function useWorkThreadOf(sessionId: string): WorkThread | undefined {
  const { allThreads } = useWorkThreads()
  return allThreads.find((t) => t.sessions.some((s) => s.sessionId === sessionId))
}

/** The toggle shows main's flag: a press asks main, and the change comes back as a push.
 *  Babysit watches a pull request, so it shows only when the work has one. */
function BabysitToggle({ sessionId }: { sessionId: string }): React.JSX.Element | null {
  const { on, status } = useBabysit(sessionId)
  const thread = useWorkThreadOf(sessionId)
  if (!thread || pullRequestsOf(thread).length === 0) return null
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
  const thread = useWorkThreadOf(sessionId)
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

/** The folder a new chat runs in from its first message: a plain folder, or a repo's own
 *  checkout. A chat that will cut a worktree has no folder until it does. */
function useChatFolder(sessionId: string): string | null {
  const root = useChatContextStore((s) => {
    const chat = s.chats.get(sessionId)
    const [first] = chat?.roots ?? []
    return first?.kind === 'workspace' && chat?.mode === 'worktree' ? undefined : first
  })
  return useWorkspaceStore((s) => {
    if (root?.kind === 'folder') return root.path
    return s.workspaces.find((w) => w.id === root?.workspaceId)?.folderPath ?? null
  })
}

/** The worktree whose environment the agent uses: the tab's project folder, else the folder a
 *  new chat will run in. */
function useWorktree(sessionId: string): string | null {
  const projectId = useSessionStore((s) => s.sessions.get(sessionId)?.projectId ?? null)
  const chatFolder = useChatFolder(sessionId)
  const projectFolder = useWorkspaceStore((s) =>
    projectId === null ? null : (folderOfProject(s, projectId) ?? null)
  )
  return projectFolder ?? chatFolder
}

/** The view, its log, and the composer's draft, for what fills it and for an ask that may take
 *  focus from it. An ask takes focus only from this view, never from another pane or a draft. */
function useViewHandles() {
  const composer = useRef<ComposerHandle>(null)
  const view = useRef<HTMLElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const onFill = (text: string): void => composer.current?.fill(text)
  const mayFocus = (): boolean => {
    const active = document.activeElement
    const elsewhere = active !== null && active !== document.body && !view.current?.contains(active)
    return !elsewhere && (composer.current?.isEmpty() ?? true)
  }
  return { composer, view, log, onFill, mayFocus }
}

/** Whether the tab's agent runs a turn, and the folder and worktree it works in. */
function useTabPlace(sessionId: string) {
  const running = useSessionStore((s) => s.sessions.get(sessionId)?.agentTurn === true)
  const cwd = useSessionStore((s) => s.sessions.get(sessionId)?.cwd ?? '')
  return { running, cwd, worktree: useWorktree(sessionId) }
}

/** Above the transcript: the find bar while open, the work's links. */
function ViewTop({ sessionId, controls }: { sessionId: string; controls: FindControls }) {
  return (
    <>
      {controls.find && <FindBar find={controls.find} controls={controls} />}
      <WorkLinks sessionId={sessionId} />
    </>
  )
}

type DockProps = AskDockProps & RunningBarProps & { running: boolean; exited: AgentExit | null }

/** Between the transcript and the composer: what the agent asks, else that it runs. */
function Dock({ asks, mayFocus, running, exited, ...bar }: DockProps): React.JSX.Element | null {
  if (asks.length > 0) return <AskDock sessionId={bar.sessionId} asks={asks} mayFocus={mayFocus} />
  return running && !exited ? <RunningBar {...bar} /> : null
}

export function AgentView({ sessionId }: { sessionId: string }): React.JSX.Element {
  const agent = useAgentTranscript(sessionId)
  const { transcript, asks, exited } = agent
  const { running, cwd, worktree } = useTabPlace(sessionId)
  const controls = useFind()
  useEffect(() => recordUse('core.agent.view', 'shown'), [sessionId])
  const { composer, view, log, onFill, mayFocus } = useViewHandles()
  const marks = { find: controls.find ?? noFind, onShowSource: showSourceWith(controls) }
  const transcriptProps = { transcript, running, asks, cwd, worktree, log, marks, onFill }
  return (
    <section
      ref={view}
      className="agent-view"
      aria-label="Agent session"
      onKeyDown={openFindOnKey(controls)}
    >
      <div className="agent-view__main">
        <ViewTop sessionId={sessionId} controls={controls} />
        <TranscriptLog {...transcriptProps} exited={!!exited} onMatchCount={controls.setTotal} />
        <CiteLayer log={log} tabId={sessionId} />
        <ChatGreeting sessionId={sessionId} transcript={transcript} onPick={onFill} />
        <Dock {...agent} {...{ sessionId, mayFocus, running, cwd }} />
        <ComposerOrExit
          {...{ sessionId, running, exited, transcript, marks, worktree, composer, onFill, asks }}
        />
      </div>
      <ContextRail {...{ sessionId, transcript, cwd, running }} />
    </section>
  )
}

interface ComposerOrExitProps {
  sessionId: string
  running: boolean
  exited: AgentExit | null
  transcript: Transcript
  marks: Pick<TranscriptMarks, 'onShowSource'>
  worktree: string | null
  asks: AgentAsk[]
  composer: React.Ref<ComposerHandle>
  onFill: (text: string) => void
}

/** The composer while the agent runs; the exit card once it has exited. */
function ComposerOrExit({ composer, ...props }: ComposerOrExitProps): React.JSX.Element {
  const { sessionId, exited, transcript, onFill } = props
  if (exited) {
    return (
      <ExitCard sessionId={sessionId} exitCode={exited.exitCode} entries={transcript.entries} />
    )
  }
  const setUp = (): void => onFill(environmentSetupPrompt())
  return (
    <Composer
      ref={composer}
      sessionId={sessionId}
      running={props.running}
      onShowSource={props.marks.onShowSource}
      commands={transcript.commands}
      actions={
        <>
          <AgentConfigPickers sessionId={sessionId} />
          <BabysitToggle sessionId={sessionId} />
        </>
      }
      context={<AgentEnvironmentLine worktree={props.worktree} onSetUp={setUp} />}
      placeholder={props.asks.length > 0 ? 'Or tell the agent what to do instead' : undefined}
    />
  )
}
