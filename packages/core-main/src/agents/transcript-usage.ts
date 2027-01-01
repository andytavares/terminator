import * as fs from 'node:fs'
import * as path from 'node:path'
import type { AgentOutput } from '../../../core-shared/src/types/index.js'
import {
  addTokens,
  emptyTokens,
  type TokenCounts,
} from '../../../core-shared/src/agents/model-prices.js'

// Reads a Claude Code transcript (one JSON object per line) for what a session cost and said.
// Claude Code writes one line per content block of an assistant message, each carrying the
// message's full usage, so usage is counted once per `message.id` while text is taken from every line.

const PROMPT_MAX_CHARS = 200
const TEXT_MAX_CHARS = 600
const KEPT_TEXTS = 5
const REPLY_MAX_CHARS = 20_000
// Any line of an Artifact result; a sentence's closing punctuation is not part of the link.
const PUBLISHED_LINE = /^Published (\S.*?) at (https?:\/\/\S+?)[.,;:]?(?:\s|$)/m
const PULL_REQUEST_URL = /https:\/\/github\.com\/[^/\s]+\/([^/\s]+)\/pull\/(\d+)/
const OPENS_PULL_REQUEST = /\bgh\s+pr\s+create\b/
const PUBLISHES_ARTIFACT = /^mcp__claude-artifacts__(publish_files|publish_version|edit_version)$/

export interface TranscriptUsage {
  byModel: Record<string, TokenCounts>
  firstUserPrompt: string | null
  lastAssistantTexts: string[]
  /** The last words of the agent, whole up to REPLY_MAX_CHARS, and when it wrote them. */
  lastReply: { text: string; at: string | null } | null
  firstTimestamp: string | null
  lastTimestamp: string | null
  /** The pages and pull requests the agent made, oldest first, each link once. */
  outputs: AgentOutput[]
}

interface ParseState extends TranscriptUsage {
  seenMessageIds: Set<string>
  /** The tool calls whose result may name an output, by tool_use id, until that result comes. */
  pendingCalls: Map<string, AgentOutput['kind']>
}

interface CacheEntry {
  mtimeMs: number
  size: number
  /** Bytes of whole lines already read; a line still being written is left for the next read. */
  offset: number
  state: ParseState
  result: TranscriptUsage
}

const cache = new Map<string, CacheEntry>()

/** @internal */
export function forgetTranscriptCache(): void {
  cache.clear()
}

type MessageContent = string | ContentBlock[]

interface ContentBlock {
  type?: string
  text?: string
  id?: string
  name?: string
  input?: { command?: unknown }
  tool_use_id?: string
  content?: MessageContent
}

interface TranscriptLine {
  type?: string
  timestamp?: string
  message?: {
    id?: string
    model?: string
    content?: MessageContent
    usage?: Record<string, number | undefined>
  }
}

function emptyState(): ParseState {
  return {
    byModel: {},
    firstUserPrompt: null,
    lastAssistantTexts: [],
    lastReply: null,
    firstTimestamp: null,
    lastTimestamp: null,
    outputs: [],
    seenMessageIds: new Set(),
    pendingCalls: new Map(),
  }
}

function messageText(content: MessageContent | undefined): string {
  if (typeof content === 'string') return content.trim()
  return (content ?? [])
    .filter((block) => block.type === 'text' && block.text)
    .map((block) => block.text!.trim())
    .join('\n')
    .trim()
}

function tokensOf(usage: Record<string, number | undefined>): TokenCounts {
  return {
    input: usage.input_tokens ?? 0,
    output: usage.output_tokens ?? 0,
    cacheCreation: usage.cache_creation_input_tokens ?? 0,
    cacheRead: usage.cache_read_input_tokens ?? 0,
  }
}

/** True when this message id has not been counted before, and records it. */
function firstSighting(state: ParseState, id: string | undefined): boolean {
  if (!id) return true
  if (state.seenMessageIds.has(id)) return false
  state.seenMessageIds.add(id)
  return true
}

function countUsage(state: ParseState, message: NonNullable<TranscriptLine['message']>): void {
  const { id, model, usage } = message
  if (!usage || !model || model === '<synthetic>' || !firstSighting(state, id)) return
  addTokens((state.byModel[model] ??= emptyTokens()), tokensOf(usage))
}

function noteTimestamp(state: ParseState, timestamp: string | undefined): void {
  if (!timestamp) return
  state.firstTimestamp ??= timestamp
  state.lastTimestamp = timestamp
}

function noteUserPrompt(state: ParseState, text: string): void {
  if (text && state.firstUserPrompt === null)
    state.firstUserPrompt = text.slice(0, PROMPT_MAX_CHARS)
}

function noteAssistantText(state: ParseState, text: string, at: string | null): void {
  if (!text) return
  state.lastReply = { text: text.slice(0, REPLY_MAX_CHARS), at }
  const kept = [...state.lastAssistantTexts, text.slice(0, TEXT_MAX_CHARS)]
  state.lastAssistantTexts = kept.slice(-KEPT_TEXTS)
}

function outputKindOf(call: ContentBlock): AgentOutput['kind'] | null {
  if (call.name === 'Artifact' || PUBLISHES_ARTIFACT.test(call.name ?? '')) return 'page'
  const command = call.input?.command
  const opensPullRequest = typeof command === 'string' && OPENS_PULL_REQUEST.test(command)
  return call.name === 'Bash' && opensPullRequest ? 'pull-request' : null
}

/** The file's name, or its folder's when the file is the folder's `index` page. */
function pageLabel(publishedPath: string): string {
  const name = path.basename(publishedPath, path.extname(publishedPath))
  return name === 'index' ? path.basename(path.dirname(publishedPath)) : name
}

/** The page on a line of JSON, as the artifacts server answers a publish; null for any other line. */
function publishedPageOn(line: string): AgentOutput | null {
  try {
    const { title, url } = JSON.parse(line) as { title?: unknown; url?: unknown }
    if (typeof title !== 'string' || typeof url !== 'string') return null
    return { kind: 'page', label: title, url }
  } catch {
    return null
  }
}

// A successful publish answers with one line of JSON and then notes; a refusal is a sentence.
function publishedPageIn(resultText: string): AgentOutput | null {
  return resultText.split('\n').map(publishedPageOn).find(Boolean) ?? null
}

function outputIn(kind: AgentOutput['kind'], resultText: string): AgentOutput | null {
  if (kind === 'page') {
    const published = PUBLISHED_LINE.exec(resultText)
    if (!published) return publishedPageIn(resultText)
    return { kind, label: pageLabel(published[1]), url: published[2] }
  }
  const pullRequest = PULL_REQUEST_URL.exec(resultText)
  return pullRequest && { kind, label: `${pullRequest[1]}#${pullRequest[2]}`, url: pullRequest[0] }
}

function blocksOf(content: MessageContent | undefined): ContentBlock[] {
  return Array.isArray(content) ? content : []
}

function noteToolCalls(state: ParseState, content: MessageContent | undefined): void {
  for (const block of blocksOf(content)) {
    const kind = block.type === 'tool_use' && block.id ? outputKindOf(block) : null
    if (kind) state.pendingCalls.set(block.id!, kind)
  }
}

function noteToolResults(state: ParseState, content: MessageContent | undefined): void {
  for (const block of blocksOf(content)) {
    const kind = block.type === 'tool_result' && state.pendingCalls.get(block.tool_use_id ?? '')
    if (!kind) continue
    state.pendingCalls.delete(block.tool_use_id!)
    const output = outputIn(kind, messageText(block.content))
    if (output && !state.outputs.some((made) => made.url === output.url)) state.outputs.push(output)
  }
}

function applyLine(state: ParseState, line: TranscriptLine): void {
  const { message } = line
  if (!message || (line.type !== 'assistant' && line.type !== 'user')) return
  noteTimestamp(state, line.timestamp)
  const text = messageText(message.content)
  if (line.type === 'user') {
    noteToolResults(state, message.content)
    return noteUserPrompt(state, text)
  }
  countUsage(state, message)
  noteAssistantText(state, text, line.timestamp ?? null)
  noteToolCalls(state, message.content)
}

function applyText(state: ParseState, text: string): void {
  for (const raw of text.split('\n')) {
    try {
      applyLine(state, JSON.parse(raw) as TranscriptLine)
    } catch {
      // A line that is not JSON carries nothing to count.
    }
  }
}

/** Reads bytes [start, end) of the file as text. */
async function readByteRange(file: string, start: number, end: number): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of fs.createReadStream(file, { start, end: end - 1 })) {
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function snapshot(state: ParseState): TranscriptUsage {
  const { seenMessageIds: _seen, pendingCalls: _pending, ...result } = state
  return { ...result, byModel: structuredClone(result.byModel), outputs: [...result.outputs] }
}

async function readFromCache(file: string): Promise<TranscriptUsage> {
  const { mtimeMs, size } = await fs.promises.stat(file)
  const cached = cache.get(file)
  if (cached && cached.mtimeMs === mtimeMs && cached.size === size) return cached.result

  const grew = cached !== undefined && size > cached.size
  const state = grew ? cached.state : emptyState()
  const start = grew ? cached.offset : 0
  const tail = await readByteRange(file, start, size)
  const lastNewline = tail.lastIndexOf('\n')
  const whole = lastNewline === -1 ? '' : tail.slice(0, lastNewline)
  applyText(state, whole)
  const offset = start + Buffer.byteLength(whole, 'utf8') + (lastNewline === -1 ? 0 : 1)

  const result = snapshot(state)
  cache.set(file, { mtimeMs, size, offset, state, result })
  return result
}

/** The last read queued for each file: a read starts only once the one before it has stored its state. */
const queued = new Map<string, Promise<unknown>>()

/** Token usage by model, the opening prompt and latest assistant words, and the outputs of a transcript. */
export function readTranscriptUsage(file: string): Promise<TranscriptUsage> {
  const read = (queued.get(file) ?? Promise.resolve()).then(() => readFromCache(file))
  const settled = read.catch(() => undefined)
  queued.set(file, settled)
  void settled.then(() => {
    if (queued.get(file) === settled) queued.delete(file)
  })
  return read
}
