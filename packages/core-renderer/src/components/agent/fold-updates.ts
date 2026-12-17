import type { AgentUpdate } from '@terminator/extension-sdk'
import { linesFromTexts } from '@terminator/extension-ui'
import type { EnvRunResult } from '../../../../core-shared/src/schemas/environment.schema'

type MessageRole = 'agent' | 'thought' | 'user'

type ToolOutput =
  | { kind: 'diff'; path: string; oldText: string | null; newText: string }
  | { kind: 'text'; text: string }

export type ToolEntry = {
  kind: 'tool'
  toolCallId: string
  title: string
  toolKind: string | null
  status: string | null
  /** The command or path the tool works on. */
  detail: string | null
  output: ToolOutput[]
  /** When the last update for this tool call arrived, in ms since the epoch. */
  at: number
}

/** An image as the person sent it, base64 in `data`. */
export interface SentImage {
  mimeType: string
  data: string
}

export type TranscriptEntry =
  { kind: 'message'; role: MessageRole; text: string; at: number; images?: SentImage[] } | ToolEntry

/** A skill or command the agent offers, typed after a `/`. */
export interface AgentCommand {
  name: string
  description: string
  /** What to type after the name, when the command takes input. */
  hint: string | null
}

interface PlanItem {
  content: string
  status: string
  priority: string
}

export interface Usage {
  used: number
  size: number
  cost?: { amount: number; currency: string }
}

export interface Transcript {
  entries: TranscriptEntry[]
  plan: PlanItem[] | null
  usage: Usage | null
  commands: AgentCommand[]
  /** When the last update arrived; null before the first. */
  updatedAt: number | null
}

export const emptyTranscript: Transcript = {
  entries: [],
  plan: null,
  usage: null,
  commands: [],
  updatedAt: null,
}

const ROLE_OF: Record<string, MessageRole> = {
  agent_message_chunk: 'agent',
  agent_thought_chunk: 'thought',
  user_message_chunk: 'user',
}

type Json = Record<string, unknown>
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null
const asString = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/** The command or path a tool input names, for a one-line label. */
export function inputSummary(rawInput: unknown): string | null {
  if (!isRecord(rawInput)) return null
  return (
    asString(rawInput.command) ??
    asString(rawInput.file_path) ??
    asString(rawInput.path) ??
    asString(rawInput.host)
  )
}

function diffOutput(item: Json): ToolOutput {
  return {
    kind: 'diff',
    path: asString(item.path) ?? '',
    oldText: asString(item.oldText),
    newText: asString(item.newText) ?? '',
  }
}

function outputItem(item: unknown): ToolOutput[] {
  if (!isRecord(item)) return []
  if (item.type === 'diff') return [diffOutput(item)]
  const text = isRecord(item.content) ? asString(item.content.text) : null
  return text === null ? [] : [{ kind: 'text', text }]
}

const outputOf = (content: unknown): ToolOutput[] =>
  Array.isArray(content) ? content.flatMap(outputItem) : []

function locationOf(update: Json): string | null {
  const first = Array.isArray(update.locations) ? update.locations[0] : undefined
  return isRecord(first) ? asString(first.path) : null
}

interface Chunk {
  role: MessageRole
  text: string
  at: number
}

function withChunk(entries: TranscriptEntry[], { role, text, at }: Chunk) {
  const last = entries[entries.length - 1]
  // Main publishes each sent message as one chunk, so user chunks never join.
  if (last?.kind === 'message' && last.role === role && role !== 'user') {
    return [...entries.slice(0, -1), { ...last, text: last.text + text, at }]
  }
  return [...entries, { kind: 'message' as const, role, text, at }]
}

function newTool(update: Json, at: number): ToolEntry {
  return {
    kind: 'tool',
    toolCallId: asString(update.toolCallId) ?? '',
    title: asString(update.title) ?? '',
    toolKind: asString(update.kind),
    status: asString(update.status),
    detail: inputSummary(update.rawInput) ?? locationOf(update),
    output: outputOf(update.content),
    at,
  }
}

const keep = <T>(next: T | null, previous: T): T => next ?? previous

/** Changed fields only: a field the update leaves out keeps its value. */
function updatedTool(tool: ToolEntry, update: Json, at: number): ToolEntry {
  return {
    ...tool,
    at,
    title: keep(asString(update.title), tool.title),
    toolKind: keep(asString(update.kind), tool.toolKind),
    status: keep(asString(update.status), tool.status),
    detail: keep(inputSummary(update.rawInput) ?? locationOf(update), tool.detail),
    output: Array.isArray(update.content) ? outputOf(update.content) : tool.output,
  }
}

function withToolUpdate(entries: TranscriptEntry[], update: Json, at: number) {
  return entries.map((entry) =>
    entry.kind === 'tool' && entry.toolCallId === update.toolCallId
      ? updatedTool(entry, update, at)
      : entry
  )
}

function imageOf(content: Json): SentImage | null {
  const [mimeType, data] = [asString(content.mimeType), asString(content.data)]
  return content.type === 'image' && mimeType !== null && data !== null ? { mimeType, data } : null
}

/** Main publishes a sent message's images as user chunks right after its text. */
function withImage(entries: TranscriptEntry[], image: SentImage): TranscriptEntry[] {
  const last = entries[entries.length - 1]
  if (last?.kind !== 'message' || last.role !== 'user') return entries
  return [...entries.slice(0, -1), { ...last, images: [...(last.images ?? []), image] }]
}

function foldChunk(transcript: Transcript, update: Json, chunk: Omit<Chunk, 'text'>): Transcript {
  const image = isRecord(update.content) && chunk.role === 'user' ? imageOf(update.content) : null
  if (image) return { ...transcript, entries: withImage(transcript.entries, image) }
  const text = isRecord(update.content) ? asString(update.content.text) : null
  if (text === null) return transcript
  return { ...transcript, entries: withChunk(transcript.entries, { ...chunk, text }) }
}

function commandOf(item: unknown): AgentCommand[] {
  if (!isRecord(item)) return []
  const name = asString(item.name)
  // ACP reserves other types for entries that are not slash commands; the Claude adapter sends none.
  if (name === null || (item.type !== undefined && item.type !== 'command')) return []
  const hint = isRecord(item.input) ? asString(item.input.hint) : null
  return [{ name, description: asString(item.description) ?? '', hint }]
}

/** Each update replaces the whole list, as ACP's `available_commands_update` says. */
const commandsOf = (update: Json): AgentCommand[] =>
  Array.isArray(update.availableCommands) ? update.availableCommands.flatMap(commandOf) : []

/** Adds one agent update, which arrived `at` ms since the epoch, to the transcript; an update that
 *  draws nothing returns it unchanged. */
export const foldUpdates = (
  transcript: Transcript,
  update: AgentUpdate,
  at: number
): Transcript => ({
  ...foldUpdate(transcript, update, at),
  updatedAt: at,
})

function foldUpdate(transcript: Transcript, update: AgentUpdate, at: number): Transcript {
  const role = ROLE_OF[update.sessionUpdate]
  if (role) return foldChunk(transcript, update, { role, at })
  switch (update.sessionUpdate) {
    case 'tool_call':
      return { ...transcript, entries: [...transcript.entries, newTool(update, at)] }
    case 'tool_call_update':
      return { ...transcript, entries: withToolUpdate(transcript.entries, update, at) }
    case 'available_commands_update':
      return { ...transcript, commands: commandsOf(update) }
    case 'plan':
      return { ...transcript, plan: update.entries as PlanItem[] }
    case 'usage_update':
      return {
        ...transcript,
        usage: {
          used: update.used as number,
          size: update.size as number,
          cost: update.cost as Usage['cost'],
        },
      }
    default:
      return transcript
  }
}

/** A session's history as main answers it: `at[i]` is when `data[i]` arrived. */
export const foldHistory = ({ data, at }: { data: AgentUpdate[]; at: number[] }): Transcript =>
  data.reduce((transcript, update, i) => foldUpdates(transcript, update, at[i]), emptyTranscript)

/** A path relative to the session directory; a path outside it stays as it is. */
export function relativeTo(cwd: string, path: string): string {
  // An agent reports real paths: on macOS /var and /tmp resolve to /private/var and /private/tmp.
  const real = (p: string): string => p.replace(/^\/private(?=\/)/, '')
  const [folder, file] = [real(cwd), real(path)]
  return folder && file.startsWith(`${folder}/`) ? file.slice(folder.length + 1) : path
}

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled'

const TOOL_STATUSES: readonly string[] = [
  'pending',
  'in_progress',
  'completed',
  'failed',
  'cancelled',
]

/** An ACP tool status; a missing or unknown one reads as still waiting. */
export function toolStatus(status: string | null): ToolStatus {
  return status !== null && TOOL_STATUSES.includes(status) ? (status as ToolStatus) : 'pending'
}

/** "12 passed": the last pass count a test runner printed, if the output holds one. */
export function testResultOf(output: string): string | undefined {
  const counts = output.match(/\b\d+ passed\b/g) ?? []
  return counts[counts.length - 1]
}

/** A tool call's one-line label, so a command or path never prints twice. */
export function toolLabel(tool: ToolEntry, cwd: string): { title: string; detail: string | null } {
  const repeats = tool.detail === tool.title
  // Claude Code sends a command as the title, and the command is the detail too.
  if (repeats && tool.toolKind === 'execute') return { title: 'Ran', detail: tool.detail }
  if (repeats || tool.detail === null) return { title: tool.title, detail: null }
  const detail = relativeTo(cwd, tool.detail)
  // The Claude adapter puts the path in a read's or an edit's title: "Read src/server.ts".
  const inTitle = tool.title.includes(detail) || tool.title.includes(tool.detail)
  return { title: tool.title, detail: inTitle ? null : detail }
}

interface ChangedFile {
  path: string
  added: number
  removed: number
}

export interface Turn {
  entries: TranscriptEntry[]
  /** One row per file, however many edits touched it. */
  changes: ChangedFile[]
  /** From the sent message to the agent's last update; null with no prompt or nothing after it. */
  workedMs: number | null
}

type DiffOutput = Extract<ToolOutput, { kind: 'diff' }>

const diffLines = new WeakMap<DiffOutput, ReturnType<typeof linesFromTexts>>()

/** A diff's lines, worked out once per diff: the transcript re-renders as text streams in. */
export function diffLinesOf(out: DiffOutput): ReturnType<typeof linesFromTexts> {
  const known = diffLines.get(out)
  if (known) return known
  const lines = linesFromTexts(out.oldText, out.newText)
  diffLines.set(out, lines)
  return lines
}

/** One row per file the entries changed, however many edits touched it. */
export function changesOf(entries: TranscriptEntry[]): ChangedFile[] {
  const byPath = new Map<string, ChangedFile>()
  for (const entry of entries) {
    if (entry.kind !== 'tool') continue
    for (const out of entry.output) {
      if (out.kind !== 'diff') continue
      const file = byPath.get(out.path) ?? { path: out.path, added: 0, removed: 0 }
      for (const line of diffLinesOf(out)) {
        if (line.type === 'add') file.added++
        if (line.type === 'remove') file.removed++
      }
      byPath.set(out.path, file)
    }
  }
  return [...byPath.values()]
}

/** The entries cut into turns: a turn starts at each message the person sent. */
export function splitTurns(entries: TranscriptEntry[]): Turn[] {
  const groups: TranscriptEntry[][] = []
  for (const entry of entries) {
    const startsTurn = entry.kind === 'message' && entry.role === 'user'
    if (startsTurn || groups.length === 0) groups.push([entry])
    else groups[groups.length - 1].push(entry)
  }
  return groups.map((group) => ({
    entries: group,
    changes: changesOf(group),
    workedMs: workedMsOf(group),
  }))
}

function workedMsOf([first, ...rest]: TranscriptEntry[]): number | null {
  const prompt = first?.kind === 'message' && first.role === 'user' ? first : null
  if (prompt === null || rest.length === 0) return null
  return Math.max(...rest.map((entry) => entry.at)) - prompt.at
}

export type TurnState = 'running' | 'needs-you' | 'done' | 'failed'

/** Where a turn sits in its session. A questions ask has no `toolCallId`. */
interface TurnContext {
  running: boolean
  /** The session's last turn. */
  last: boolean
  exited: boolean
  asks: readonly { toolCallId?: string }[]
}

type Ask = TurnContext['asks'][number]

const waitsOn = (tools: ToolEntry[], context: TurnContext) => (ask: Ask) =>
  ask.toolCallId === undefined
    ? context.last
    : tools.some((tool) => tool.toolCallId === ask.toolCallId)

/** A failed step, or one the agent's exit cut off, as the turn's last. */
function stoppedOnFailure(lastTool: ToolEntry, context: TurnContext): boolean {
  const status = toolStatus(lastTool.status)
  const cutOff =
    context.exited && context.last && (status === 'pending' || status === 'in_progress')
  return status === 'failed' || cutOff || environmentStep(lastTool)?.failed === true
}

/** A turn's one state: an open ask wins over everything, then a running turn, then a failed
 *  last step; any other turn is done. */
export function turnState(turn: Turn, context: TurnContext): TurnState {
  const tools = turn.entries.filter((entry): entry is ToolEntry => entry.kind === 'tool')
  if (context.asks.some(waitsOn(tools, context))) return 'needs-you'
  if (context.running && context.last) return 'running'
  const lastTool = tools[tools.length - 1]
  return lastTool !== undefined && stoppedOnFailure(lastTool, context) ? 'failed' : 'done'
}

export interface EnvironmentStep {
  verb: string
  subject: string | null
  /** A failed call, or a run that exited non-zero or timed out though the call completed. */
  failed: boolean
  /** What an env_run's command exited with; null for any other step. */
  exitCode: number | null
  output: string | null
  blocked: string[]
}

const ENVIRONMENT_VERBS: Record<string, string> = {
  env_status: 'Checked environment',
  env_up: 'Started environment',
  env_run: 'Ran in environment',
  env_logs: 'Read environment log',
  env_egress: 'Listed blocked requests',
  env_open: 'Found preview address',
  env_reset: 'Reset environment',
  env_allow_host: 'Allow host',
}

/** The JSON a Terminator tool answered, also when the adapter fenced it as ```json. */
function toolResult(tool: ToolEntry): { text: string | null; json: unknown } {
  const texts = tool.output.flatMap((out) => (out.kind === 'text' ? [out.text] : []))
  const text = texts.length === 0 ? null : texts.join('')
  const body = text?.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, '$1')
  try {
    return { text, json: body === undefined ? null : JSON.parse(body) }
  } catch {
    return { text, json: null }
  }
}

const isRunResult = (json: unknown): json is EnvRunResult =>
  isRecord(json) &&
  typeof json.exitCode === 'number' &&
  typeof json.timedOut === 'boolean' &&
  typeof json.output === 'string' &&
  Array.isArray(json.blocked)

function runStep(tool: ToolEntry, json: unknown): Omit<EnvironmentStep, 'verb'> {
  const callFailed = toolStatus(tool.status) === 'failed'
  if (!isRunResult(json))
    return { subject: tool.detail, failed: callFailed, exitCode: null, output: null, blocked: [] }
  return {
    subject: tool.detail,
    failed: callFailed || json.exitCode !== 0 || json.timedOut,
    exitCode: json.exitCode,
    output: json.output,
    blocked: json.blocked,
  }
}

function blockedHosts(json: unknown): string[] {
  if (!Array.isArray(json)) return []
  const hosts = json.flatMap((event) =>
    isRecord(event) && event.action === 'block' && typeof event.host === 'string'
      ? [event.host]
      : []
  )
  return [...new Set(hosts)]
}

function subjectOf(name: string, tool: ToolEntry, json: unknown): string | null {
  if (name === 'env_allow_host') return tool.detail
  if (!isRecord(json)) return null
  if (name === 'env_status') return json.state === 'down' ? 'not started' : asString(json.state)
  return name === 'env_up' || name === 'env_open' ? asString(json.url) : null
}

/** The words for an environment tool; a start that failed reads as what was tried. */
function verbOf(name: string, tool: ToolEntry): string | undefined {
  if (name === 'env_up' && toolStatus(tool.status) === 'failed') return 'Start environment'
  return ENVIRONMENT_VERBS[name]
}

/** A Terminator environment tool call in words, from any server name such as
 *  `mcp__terminator-dev__env_run`; null for any other tool. */
export function environmentStep(tool: ToolEntry): EnvironmentStep | null {
  const name = /__(env_[a-z_]+)$/.exec(tool.title)?.[1]
  const verb = name === undefined ? undefined : verbOf(name, tool)
  if (name === undefined || verb === undefined) return null
  const { text, json } = toolResult(tool)
  if (name === 'env_run') return { verb, ...runStep(tool, json) }
  const failed = toolStatus(tool.status) === 'failed'
  const logs = name === 'env_logs' && isRecord(json) ? asString(json.text) : null
  return {
    verb,
    subject: subjectOf(name, tool, json),
    failed,
    exitCode: null,
    output: failed ? text : logs,
    blocked: name === 'env_egress' ? blockedHosts(json) : [],
  }
}
