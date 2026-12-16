import { randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync } from 'node:fs'
import { PROTOCOL_VERSION } from '@agentclientprotocol/sdk/unstable'
import type { z } from 'zod'
import type {
  CancelNotification,
  CreateElicitationRequest,
  CreateElicitationResponse,
  InitializeRequest,
  InitializeResponse,
  LoadSessionRequest,
  LoadSessionResponse,
  NewSessionRequest,
  NewSessionResponse,
  PromptRequest,
  PromptResponse,
  SetSessionConfigOptionRequest,
  SetSessionConfigOptionResponse,
  SetSessionModeRequest,
  RequestPermissionOutcome,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionNotification,
} from '@agentclientprotocol/sdk/unstable'
import type {
  AgentConfigOption,
  AgentDescriptor,
  AgentPermissionAsk,
  AgentPermissionSettled,
  AgentStarted,
  AgentsAPI,
  AgentUpdate,
  RunAgentOnceInput,
  RunAgentOnceResult,
  StartAgentInput,
} from '@terminator/extension-sdk'
import type { QueuedMessage } from '../../../../core-shared/src/schemas/agents.schema.js'
import { makeLogger } from '../../logger.js'
import { clearTurn, setTurn } from '../agent-turns.js'
import { clearAsk, raiseAsk } from '../ask-watcher.js'
import type {
  AgentConversation,
  AgentQuestionsAsk,
  AgentQuestionsContent,
} from '../../../../core-shared/src/types/index.js'
import type { AgentStartInputSchema } from '../../../../core-shared/src/schemas/agents.schema.js'
import type { AgentLog, TimedUpdate } from './agent-log.js'
import { questionFieldsOf } from './agent-questions.js'

const logger = makeLogger('agent-service')
const DEFAULT_TIMEOUT_MS = 300_000
const DEFAULT_START_TIMEOUT_MS = 60_000

/** The calls the service makes on an agent, over the client's ACP connection. @internal */
export interface AgentCalls {
  initialize(params: InitializeRequest): Promise<InitializeResponse>
  newSession(params: NewSessionRequest): Promise<NewSessionResponse>
  loadSession(params: LoadSessionRequest): Promise<LoadSessionResponse | void>
  setSessionMode(params: SetSessionModeRequest): Promise<unknown>
  setSessionConfigOption(
    params: SetSessionConfigOptionRequest
  ): Promise<SetSessionConfigOptionResponse>
  prompt(params: PromptRequest): Promise<PromptResponse>
  cancel(params: CancelNotification): Promise<void>
  /** An extension request, such as `_session/steering`. */
  request<Response, Params>(method: string, params: Params): Promise<Response>
  /** Aborts when the connection closes, which can come before the process's exit is seen. */
  readonly signal?: AbortSignal
}

/** What the client answers when the agent asks for permission or input, or sends an update. */
export interface AgentClient {
  requestPermission(params: RequestPermissionRequest): Promise<RequestPermissionResponse>
  createElicitation(params: CreateElicitationRequest): Promise<CreateElicitationResponse>
  sessionUpdate(params: SessionNotification): void
}

/** A started agent process: its ACP calls, and how to learn of and force its end. @internal */
export interface AgentLink {
  agent: AgentCalls
  onExit(listener: (exitCode: number | null) => void): void
  kill(): void
  /** The last of what the process wrote to stderr: where an agent says why it failed. */
  stderrTail(): string
}

export interface AgentServiceDeps {
  /** Starts the agent's process. `client` receives the agent's requests and updates. */
  connect(request: { agentId: string; client: AgentClient }): Promise<AgentLink>
  listAgents(): AgentDescriptor[]
  defaultAgentId(): string
  log: AgentLog
  scratchDirectory: string
  scrollbackLimit(): number
  broadcast(channel: string, payload: unknown): void
  /** A session opened a tab: keep its conversation on the session record. */
  recordTab(session: {
    sessionId: string
    agentId: string
    cwd: string
    additionalDirectories: string[]
    tab: { projectId: string; title: string }
  }): void
  now(): number
  /** The agent conversations the session records hold, for `sessionsIn`. */
  conversations?(): AgentConversation[]
  /** A turn ended, however it stopped: what the agent made may have changed. */
  onTurnEnd?(sessionId: string): void
  /** How long an agent may take to open a session before it is killed. Default 60 s. */
  startTimeoutMs?: number
}

/** The extension API's start input, with the folders the agent works in beside `cwd`. */
export type AgentStartInput = StartAgentInput & { additionalDirectories?: string[] }

export interface AgentService extends AgentsAPI {
  start(input: AgentStartInput): Promise<AgentStarted | null>
  /** Replaces the follow-up queue: sent one by one, each after a turn that ended on its own.
   * With no turn running, the first message goes at once. */
  queueSet(sessionId: string, messages: QueuedMessage[]): void
  /** The follow-up queue as it stands, for a tab that opens after it was set. */
  queueOf(sessionId: string): QueuedMessage[]
  /** Like the extension API's steer, with images after the text. */
  steer(sessionId: string, text: string, images?: PromptImage[]): Promise<void>
  /** Asks that wait for an answer now, for a view that opens after they were raised. */
  openAsks(): Array<AgentPermissionAsk | AgentQuestionsAsk>
  /** False when the ask was already answered or the session ended. Null declines it. */
  answerQuestions(
    sessionId: string,
    requestId: string,
    content: AgentQuestionsContent | null
  ): Promise<boolean>
  /** Turns the session's Babysit mode on or off; it starts off and is not saved. */
  setBabysit(sessionId: string, on: boolean): void
  /** The Babysit mode and status line as they stand, for a tab that opens after they were set. */
  babysitOf(sessionId: string): AgentBabysit
  /** The session's config options (agent, model, effort…) as they stand; none when it is not live. */
  configOf(sessionId: string): AgentConfigOption[]
  readHistory(sessionId: string): AgentUpdate[]
  readTimedHistory(sessionId: string): TimedUpdate[]
  disposeAll(): Promise<void>
}

interface AgentBabysit {
  on: boolean
  status: string | null
}

type BabysitChange = Parameters<Parameters<AgentsAPI['onBabysit']>[0]>[0]

interface OpenAsk {
  ask: AgentPermissionAsk
  resolve(response: RequestPermissionResponse): void
}

interface OpenQuestions {
  ask: AgentQuestionsAsk
  resolve(response: CreateElicitationResponse): void
}

/** What the agent said in its `initialize` response that the service acts on. */
interface AgentCapabilities {
  image: boolean
  steering: boolean
  additionalDirectories: boolean
}

interface Session {
  id: string
  agentId: string
  cwd: string
  /** The folders it works in beside `cwd`; sent again on every load. */
  additionalDirectories: string[]
  link: AgentLink
  /** Nobody can answer: asks are rejected. */
  unattended: boolean
  hasTab: boolean
  /** A resumed session replays its history, which the log already holds. */
  replaying: boolean
  /** How many updates its history holds: the position the next one takes. */
  logged: number
  ended: boolean
  configOptions: AgentConfigOption[]
  asks: Map<string, OpenAsk>
  questions: Map<string, OpenQuestions>
  /** The latest `_meta` each tool call reported, by tool call id. */
  toolCallMeta: Map<string, Record<string, unknown>>
  updateListeners: Set<(update: AgentUpdate) => void>
  permissionListeners: Set<(ask: AgentPermissionAsk) => void>
  settledListeners: Set<(settled: AgentPermissionSettled) => void>
  endListeners: Set<(exitCode: number | null) => void>
  idleListeners: Set<() => void>
  babysit: AgentBabysit
  /** The prompts asked for and not answered yet, sent or still waiting to be. */
  pending: Set<Promise<unknown>>
  /** How many of them the agent has now. */
  sent: number
  /** Settles once the prompts the last cancel was for have ended. */
  cancelling: Promise<unknown>
  capabilities: AgentCapabilities
  /** Messages to send, in order, as the turns before them end. */
  queue: QueuedMessage[]
  /** The last turn asked; the next one waits for it, so the agent never gets two prompts at once. */
  lastTurn: Promise<unknown>
  /** How many cancels there were; a prompt cancelled by none since it was asked was dropped. */
  cancels: number
}

type Choice = { value: string; name: string; description?: string | null }

function flattenChoices(choices: Array<Choice | { options: Choice[] }>) {
  return choices
    .flatMap((choice) => ('options' in choice ? choice.options : [choice]))
    .map(({ value, name, description }) =>
      typeof description === 'string' ? { value, name, description } : { value, name }
    )
}

/** The select options of a session; a toggle has no choices to show. */
function toConfigOptions(options: SessionConfigOption[] | null | undefined): AgentConfigOption[] {
  return (options ?? []).flatMap((option) =>
    'options' in option
      ? [
          {
            id: option.id,
            name: option.name,
            currentValue: option.currentValue,
            options: flattenChoices(option.options),
          },
        ]
      : []
  )
}

/** False only when the agent lists its modes and this is not one of them: Gemini has no `auto`. */
function offersMode(session: Session, mode: string): boolean {
  const modes = session.configOptions.find((option) => option.id === 'mode')
  return modes === undefined || modes.options.some((option) => option.value === mode)
}

function notify<T>(listeners: Set<(value: T) => void>, value: T): void {
  for (const listener of listeners) {
    try {
      listener(value)
    } catch (error) {
      logger.error('agent listener threw', { error: String(error) })
    }
  }
}

function disposer<T>(listeners: Set<(value: T) => void>, listener: (value: T) => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

function textOf(update: AgentUpdate): string {
  const content = update.content as { text?: unknown } | undefined
  return typeof content?.text === 'string' ? content.text : ''
}

/** Why an agent did not start: its own `data.details` when it gave one, else the message. */
class StartFailure extends Error {
  constructor(
    cause: unknown,
    readonly stderr: string
  ) {
    const details = (cause as { data?: { details?: unknown } } | null)?.data?.details
    super(typeof details === 'string' ? details : errorMessage(cause), { cause })
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function logStartFailure(error: unknown): string {
  const stderr = error instanceof StartFailure ? error.stderr : ''
  logger.error('agent did not start', { error: String(error), reason: errorMessage(error), stderr })
  return errorMessage(error)
}

const ONE_FOLDER_MESSAGE = 'can work in one folder only. Remove the other folders and try again.'

const UNAVAILABLE_MESSAGE = 'The agent could not start. Check that it is installed and signed in.'

const PROMPT_FAILED_MESSAGE =
  '\n\nThe agent stopped with an error before it answered. Send the message again, or start a new agent.'

const timeoutMessage = (timeoutMs: number): string =>
  `The agent did not finish within ${Math.round(timeoutMs / 1000)} seconds.`

function newSession(
  fields: Pick<Session, 'id' | 'agentId' | 'cwd' | 'additionalDirectories' | 'link' | 'unattended'>
): Session {
  return {
    ...fields,
    hasTab: false,
    replaying: false,
    logged: 0,
    ended: false,
    configOptions: [],
    asks: new Map(),
    questions: new Map(),
    toolCallMeta: new Map(),
    updateListeners: new Set(),
    permissionListeners: new Set(),
    settledListeners: new Set(),
    endListeners: new Set(),
    idleListeners: new Set(),
    babysit: { on: false, status: null },
    pending: new Set(),
    sent: 0,
    cancelling: Promise.resolve(),
    capabilities: { image: false, steering: false, additionalDirectories: false },
    queue: [],
    lastTurn: Promise.resolve(),
    cancels: 0,
  }
}

/** How an ask ended, by the kind of the option chosen. */
function settledAs(
  ask: AgentPermissionAsk,
  outcome: RequestPermissionOutcome
): AgentPermissionSettled['outcome'] {
  if (outcome.outcome === 'cancelled') return 'cancelled'
  const kind = ask.options.find((option) => option.optionId === outcome.optionId)?.kind ?? ''
  return kind.startsWith('allow') ? 'allowed' : 'rejected'
}

const noAsksOpen = (session: Session): boolean =>
  session.asks.size === 0 && session.questions.size === 0

/** How a questions ask ended, in the words a settled permission ask uses. */
const QUESTIONS_OUTCOME: Record<string, AgentPermissionSettled['outcome']> = {
  accept: 'allowed',
  decline: 'rejected',
  cancel: 'cancelled',
}

/** `work`, or a rejection once `ms` pass without it settling. */
function withinTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms)
  })
  return Promise.race([work, expiry]).finally(() => clearTimeout(timer))
}

/** Rejects once the agent's process ends: an agent that dies while starting has no answer to wait for. */
function whenExited(link: AgentLink): Promise<never> {
  return new Promise<never>((_, reject) =>
    link.onExit((exitCode) => reject(new Error(`the agent exited with ${exitCode}`)))
  )
}

/** What the conversation shows when a prompt fails or is refused: plain words, the detail is in the log. */
function noticeOf(text: string): AgentUpdate {
  return { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } as AgentUpdate
}

/** The message as the conversation shows it: the adapter drops its own echo of what was sent. */
function sentOf(content: PromptRequest['prompt']): AgentUpdate[] {
  const text = content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('')
  const images = content.flatMap((block) =>
    block.type === 'image' ? [{ type: 'image', mimeType: block.mimeType, data: block.data }] : []
  )
  return [{ type: 'text', text }, ...images].map(
    (chunk) => ({ sessionUpdate: 'user_message_chunk', content: chunk }) as AgentUpdate
  )
}

function capabilitiesOf(response: InitializeResponse): AgentCapabilities {
  const steering = (response._meta?.steering as { supported?: unknown } | undefined)?.supported
  return {
    image: response.agentCapabilities?.promptCapabilities?.image === true,
    steering: steering === true,
    additionalDirectories:
      response.agentCapabilities?.sessionCapabilities?.additionalDirectories != null,
  }
}

const textPrompt = (text: string): PromptRequest['prompt'] => [{ type: 'text', text }]

type PromptImage = { mimeType: string; data: string }

const messagePrompt = (text: string, images: PromptImage[] = []): PromptRequest['prompt'] => [
  ...textPrompt(text),
  ...images.map(({ mimeType, data }) => ({ type: 'image' as const, mimeType, data })),
]

const IMAGES_REFUSED_MESSAGE = 'This agent cannot read images. Send the message without them.'

/** Where two spellings of a folder meet; a folder that is gone keeps its own spelling. */
function canonical(folder: string): string {
  try {
    return realpathSync(folder)
  } catch {
    return folder
  }
}

/** Starts collecting the session's reply text; the returned function reads what came so far. */
function collectReply(session: Session): () => string {
  const chunks: string[] = []
  session.updateListeners.add((update) => {
    if (update.sessionUpdate === 'agent_message_chunk') chunks.push(textOf(update))
  })
  return () => chunks.join('')
}

class AcpAgentService implements AgentService {
  private readonly sessions = new Map<string, Session>()
  private readonly modelCache = new Map<string, Promise<AgentConfigOption | null>>()
  private readonly babysitListeners = new Set<(change: BabysitChange) => void>()

  constructor(private readonly deps: AgentServiceDeps) {}

  private readonly client: AgentClient = {
    requestPermission: (params) => this.requestPermission(params),
    createElicitation: (params) => this.createElicitation(params),
    sessionUpdate: (params) => {
      const session = this.live(params.sessionId)
      if (session) {
        if (params.update.sessionUpdate === 'config_option_update')
          this.publishConfig(session, params.update.configOptions)
        return this.publishUpdate(session, params.update as AgentUpdate)
      }
      logger.warn('agent update for no live session', {
        sessionId: params.sessionId,
        kind: params.update.sessionUpdate,
      })
    },
  }

  private live(sessionId: string): Session | undefined {
    const session = this.sessions.get(sessionId)
    return session && !session.ended ? session : undefined
  }

  private rememberToolCallMeta(session: Session, update: AgentUpdate): void {
    const { toolCallId, _meta } = update
    if (typeof toolCallId === 'string' && _meta && typeof _meta === 'object')
      session.toolCallMeta.set(toolCallId, _meta as Record<string, unknown>)
  }

  private publishUpdate(session: Session, update: AgentUpdate): void {
    this.rememberToolCallMeta(session, update)
    if (session.replaying) return
    const at = this.deps.now()
    try {
      // Nobody opens a one-shot session again, so its updates are not kept.
      if (!session.unattended) this.deps.log.append(session.id, update, at)
    } catch (error) {
      logger.error('agent log write failed', { error: String(error) })
    }
    notify(session.updateListeners, update)
    // A window reads the history and hears pushes down two pipes; the position joins them.
    const position = session.logged++
    this.deps.broadcast('agents:update', { sessionId: session.id, update, position, at })
  }

  private publishSent(session: Session, content: PromptRequest['prompt']): void {
    for (const update of sentOf(content)) this.publishUpdate(session, update)
  }

  private settle(session: Session, requestId: string, outcome: RequestPermissionOutcome): boolean {
    const open = session.asks.get(requestId)
    if (!open) return false
    session.asks.delete(requestId)
    open.resolve({ outcome })
    const settled = { requestId, outcome: settledAs(open.ask, outcome) }
    notify(session.settledListeners, settled)
    this.deps.broadcast('agents:permission-settled', { sessionId: session.id, ...settled })
    if (noAsksOpen(session)) clearAsk(session.id)
    return true
  }

  private settleQuestions(
    session: Session,
    requestId: string,
    response: CreateElicitationResponse
  ): boolean {
    const open = session.questions.get(requestId)
    if (!open) return false
    session.questions.delete(requestId)
    open.resolve(response)
    const outcome = QUESTIONS_OUTCOME[response.action]
    this.deps.broadcast('agents:permission-settled', { sessionId: session.id, requestId, outcome })
    if (noAsksOpen(session)) clearAsk(session.id)
    return true
  }

  private cancelAsks(session: Session): void {
    for (const requestId of [...session.asks.keys()])
      this.settle(session, requestId, { outcome: 'cancelled' })
    for (const requestId of [...session.questions.keys()])
      this.settleQuestions(session, requestId, { action: 'cancel' })
  }

  private raise(session: Session, params: RequestPermissionRequest) {
    const { toolCall } = params
    const ask: AgentPermissionAsk = {
      sessionId: session.id,
      requestId: randomUUID(),
      toolCallId: toolCall.toolCallId,
      toolCallMeta: session.toolCallMeta.get(toolCall.toolCallId) ?? null,
      title: toolCall.title ?? '',
      kind: toolCall.kind ?? null,
      rawInput: toolCall.rawInput,
      options: params.options.map(({ optionId, name, kind }) => ({ optionId, name, kind })),
    }
    return new Promise<RequestPermissionResponse>((resolve) => {
      session.asks.set(ask.requestId, { ask, resolve })
      notify(session.permissionListeners, ask)
      this.deps.broadcast('agents:permission', { sessionId: session.id, ask })
      const since = new Date(this.deps.now()).toISOString()
      raiseAsk(session.id, { message: ask.title, since })
    })
  }

  private async requestPermission(
    params: RequestPermissionRequest
  ): Promise<RequestPermissionResponse> {
    const session = this.live(params.sessionId)
    if (!session) return { outcome: { outcome: 'cancelled' } }
    if (!session.unattended) return this.raise(session, params)
    const reject = params.options.find((option) => option.kind === 'reject_once')
    const outcome: RequestPermissionOutcome = reject
      ? { outcome: 'selected', optionId: reject.optionId }
      : { outcome: 'cancelled' }
    return { outcome }
  }

  private raiseQuestions(session: Session, ask: AgentQuestionsAsk) {
    return new Promise<CreateElicitationResponse>((resolve) => {
      session.questions.set(ask.requestId, { ask, resolve })
      this.deps.broadcast('agents:permission', { sessionId: session.id, ask })
      const since = new Date(this.deps.now()).toISOString()
      raiseAsk(session.id, { message: ask.message, since })
    })
  }

  /** Shows a form the tab can render; any other one, or one nobody can answer, is declined. */
  private async createElicitation(
    params: CreateElicitationRequest
  ): Promise<CreateElicitationResponse> {
    const session = 'sessionId' in params ? this.live(String(params.sessionId)) : undefined
    if (!session) return { action: 'cancel' }
    const fields = params.mode === 'form' ? questionFieldsOf(params.requestedSchema) : null
    if (session.unattended || !fields) return { action: 'decline' }
    const ask = { sessionId: session.id, requestId: randomUUID(), message: params.message, fields }
    return this.raiseQuestions(session, ask)
  }

  private finish(session: Session, exitCode: number | null): void {
    if (session.ended) return
    session.ended = true
    // Not the registered one: its start failed, or a resume took its id over.
    if (this.sessions.get(session.id) !== session) return
    this.sessions.delete(session.id)
    this.cancelAsks(session)
    session.toolCallMeta.clear()
    clearTurn(session.id)
    clearAsk(session.id)
    notify(session.endListeners, exitCode)
    this.deps.broadcast('agents:end', { sessionId: session.id, exitCode })
  }

  private async begin(session: Session, input: AgentStartInput): Promise<AgentConfigOption[]> {
    const { agent } = session.link
    const initialized = await agent.initialize({
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: { elicitation: { form: {} } },
    })
    session.capabilities = capabilitiesOf(initialized)
    const request = { ...this.folderFields(session), mcpServers: [], _meta: input.agentMeta ?? {} }
    if (input.resume === undefined) {
      const created = await agent.newSession(request)
      session.id = created.sessionId
      this.sessions.set(session.id, session)
      return toConfigOptions(created.configOptions)
    }
    // One agent per conversation: resuming a running one takes it over.
    const running = this.live(input.resume)
    if (running) this.closeSession(running)
    session.id = input.resume
    session.replaying = true
    this.sessions.set(session.id, session)
    const loaded = await agent.loadSession({ ...request, sessionId: input.resume })
    session.replaying = false
    session.logged = this.deps.log.readHistory(session.id).length
    return toConfigOptions(loaded?.configOptions)
  }

  /** `cwd`, and the other folders when there are any; an agent that takes none cannot start. */
  private folderFields(session: Session): { cwd: string; additionalDirectories?: string[] } {
    const { cwd, additionalDirectories } = session
    if (additionalDirectories.length === 0) return { cwd }
    if (!session.capabilities.additionalDirectories) {
      throw new Error(`${this.labelOf(session.agentId)} ${ONE_FOLDER_MESSAGE}`)
    }
    return { cwd, additionalDirectories }
  }

  private labelOf(agentId: string): string {
    return this.deps.listAgents().find((agent) => agent.id === agentId)?.label ?? agentId
  }

  /** The session, its options and its mode: all of it within the start time. */
  private async openSession(session: Session, input: AgentStartInput): Promise<void> {
    session.configOptions = await this.begin(session, input)
    if (input.mode !== undefined && offersMode(session, input.mode)) {
      await this.applyMode(session, input.mode)
    }
  }

  private async applyMode(session: Session, mode: string): Promise<void> {
    await session.link.agent.setSessionMode({ sessionId: session.id, modeId: mode })
    session.configOptions = session.configOptions.map((option) =>
      option.id === 'mode' ? { ...option, currentValue: mode } : option
    )
  }

  private async open(input: AgentStartInput, unattended: boolean): Promise<Session> {
    const agentId = input.agentId ?? this.deps.defaultAgentId()
    const link = await this.deps.connect({ agentId, client: this.client })
    const session = newSession({
      id: input.resume ?? '',
      agentId,
      cwd: input.cwd,
      additionalDirectories: input.additionalDirectories ?? [],
      link,
      unattended,
    })
    link.onExit((exitCode) => this.finish(session, exitCode))
    try {
      const limit = this.deps.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS
      const opening = Promise.race([this.openSession(session, input), whenExited(link)])
      await withinTime(opening, limit)
      return session
    } catch (error) {
      session.ended = true
      this.sessions.delete(session.id)
      link.kill()
      throw new StartFailure(error, link.stderrTail())
    }
  }

  /** A tab from the renderer's `agents:start` can be a scheduled run's hidden one. */
  private showTab(
    session: Session,
    tab: NonNullable<z.infer<typeof AgentStartInputSchema>['tab']>
  ): void {
    session.hasTab = true
    this.deps.broadcast('terminal:adopt', {
      sessionId: session.id,
      projectId: tab.projectId,
      tabTitle: tab.title,
      scrollbackLimit: this.deps.scrollbackLimit(),
      surface: 'agent',
      cwd: session.cwd,
      ...(tab.hidden === true ? { hidden: true } : {}),
    })
  }

  list = async (): Promise<AgentDescriptor[]> => this.deps.listAgents()

  async start(input: AgentStartInput): Promise<AgentStarted | null> {
    try {
      const session = await this.open(input, false)
      if (input.tab) {
        this.showTab(session, input.tab)
        this.deps.recordTab({
          sessionId: session.id,
          agentId: session.agentId,
          cwd: input.cwd,
          additionalDirectories: session.additionalDirectories,
          tab: input.tab,
        })
      }
      return {
        sessionId: session.id,
        agentId: session.agentId,
        configOptions: session.configOptions,
      }
    } catch (error) {
      input.onStartFailed?.(logStartFailure(error))
      return null
    }
  }

  async prompt(
    sessionId: string,
    text: string,
    images: PromptImage[] = []
  ): Promise<{ stopReason: string }> {
    const session = this.live(sessionId)
    if (!session) return { stopReason: 'error' }
    const content = messagePrompt(text, images)
    if (!this.readsImages(session, content)) return { stopReason: 'error' }
    return this.promptSession(session, content)
  }

  /** False when the agent cannot read the images: the message and a notice go in the transcript. */
  private readsImages(session: Session, content: PromptRequest['prompt']): boolean {
    if (session.capabilities.image || !content.some((block) => block.type === 'image')) return true
    this.publishSent(session, content)
    this.publishUpdate(session, noticeOf(IMAGES_REFUSED_MESSAGE))
    return false
  }

  queueSet(sessionId: string, messages: QueuedMessage[]): void {
    const session = this.live(sessionId)
    if (!session) return
    this.setQueue(session, messages)
    if (session.pending.size === 0) this.sendNext(session, 'end_turn')
  }

  queueOf(sessionId: string): QueuedMessage[] {
    return this.live(sessionId)?.queue ?? []
  }

  private setQueue(session: Session, messages: QueuedMessage[]): void {
    session.queue = messages
    this.deps.broadcast('agents:queue', { sessionId: session.id, messages })
  }

  async steer(sessionId: string, text: string, images: PromptImage[] = []): Promise<void> {
    const session = this.live(sessionId)
    if (!session) return
    const prompt = messagePrompt(text, images)
    if (!this.readsImages(session, prompt)) return
    const outcome = session.capabilities.steering ? await this.steered(session, prompt) : 'failed'
    if (outcome === 'joined') return this.publishSent(session, prompt)
    // A failed request may leave a turn running; a prompt beside it is not allowed.
    if (outcome === 'failed') this.cancelSession(session)
    void this.promptSession(session, prompt)
  }

  /** `idle` when the agent has no turn to join (`promptRequired`); `failed` when it refused. */
  private async steered(
    session: Session,
    prompt: PromptRequest['prompt']
  ): Promise<'joined' | 'idle' | 'failed'> {
    try {
      const answer = await session.link.agent.request<{ outcome?: string }, unknown>(
        '_session/steering',
        {
          sessionId: session.id,
          prompt,
          _meta: { steering: { idleBehavior: 'promptRequired' } },
        }
      )
      return answer.outcome === 'promptRequired' ? 'idle' : 'joined'
    } catch (error) {
      logger.error('agent steering failed', { error: String(error) })
      return 'failed'
    }
  }

  async sessionsIn(cwd: string): Promise<{ live: string[]; resumable: string | null }> {
    const folder = canonical(cwd)
    const live = [...this.sessions.values()]
      .filter((session) => !session.unattended && canonical(session.cwd) === folder)
      .map((session) => session.id)
    const here = (this.deps.conversations?.() ?? []).filter(
      (conversation) => conversation.transport === 'acp' && canonical(conversation.cwd) === folder
    )
    const last = here.reduce<AgentConversation | null>(
      (latest, next) => (latest && latest.capturedAt > next.capturedAt ? latest : next),
      null
    )
    return { live, resumable: last?.sessionId ?? null }
  }

  private promptSession(
    session: Session,
    content: PromptRequest['prompt']
  ): Promise<{ stopReason: string }> {
    // Read now: a cancel after this point waits for this turn, so the turn must not wait for it.
    const asked = { cancels: session.cancels, cancelling: session.cancelling }
    const turn = session.lastTurn.then(() => this.runTurn(session, content, asked))
    session.lastTurn = turn.catch(() => undefined)
    session.pending.add(turn)
    void turn.finally(() => session.pending.delete(turn))
    void turn.then(({ stopReason }) => this.turnEnded(session, stopReason))
    return turn
  }

  /** Tells onTurnEnd; idle when the turn ended on its own and no prompt, queued or asked, follows it. */
  private turnEnded(session: Session, stopReason: string): void {
    this.deps.onTurnEnd?.(session.id)
    if (stopReason !== 'end_turn' || session.ended) return
    if (session.queue.length > 0) return this.sendNext(session, stopReason)
    if (session.pending.size === 0) notify(session.idleListeners, undefined)
  }

  /** The head of the queue follows a turn that ended on its own; a Stop leaves the queue alone. */
  private sendNext(session: Session, stopReason: string): void {
    const [next, ...rest] = session.queue
    if (stopReason !== 'end_turn' || session.ended || next === undefined) return
    this.setQueue(session, rest)
    const content = messagePrompt(next.text, next.images)
    if (!this.readsImages(session, content)) return this.sendNext(session, stopReason)
    void this.promptSession(session, content)
  }

  private async runTurn(
    session: Session,
    content: PromptRequest['prompt'],
    asked: { cancels: number; cancelling: Promise<unknown> }
  ): Promise<{ stopReason: string }> {
    const cancelsAtAsk = asked.cancels
    // An agent's cancel also drops a prompt that reaches it before the cancelled turn has ended.
    await asked.cancelling
    if (session.ended) return { stopReason: 'error' }
    if (session.cancels !== cancelsAtAsk) return { stopReason: 'cancelled' }
    this.publishSent(session, content)
    setTurn(session.id, true)
    try {
      const first = await this.send(session, content)
      // Cancelled, but by no cancel since it was asked: the one before it dropped it.
      const dropped = first === 'cancelled' && cancelsAtAsk > 0 && session.cancels === cancelsAtAsk
      return { stopReason: dropped && !session.ended ? await this.send(session, content) : first }
    } catch (error) {
      this.promptFailed(session, error)
      return { stopReason: 'error' }
    } finally {
      if (!session.ended) setTurn(session.id, false)
    }
  }

  private promptFailed(session: Session, error: unknown): void {
    // A prompt still open when its session ended fails with the connection; the end reports it.
    if (session.ended || session.link.agent.signal?.aborted) {
      logger.info('agent prompt ended with its session', { error: String(error) })
      return
    }
    logger.error('agent prompt failed', { error: String(error) })
    // A one-shot session has no tab to show it in, and its reply is read as the answer.
    if (!session.unattended) this.publishUpdate(session, noticeOf(PROMPT_FAILED_MESSAGE))
  }

  private async send(session: Session, prompt: PromptRequest['prompt']): Promise<string> {
    session.sent += 1
    logger.debug('agent prompt sent', { sessionId: session.id })
    try {
      const { stopReason } = await session.link.agent.prompt({ sessionId: session.id, prompt })
      logger.debug('agent prompt answered', { sessionId: session.id, stopReason })
      return stopReason
    } finally {
      session.sent -= 1
    }
  }

  cancel(sessionId: string): void {
    const session = this.live(sessionId)
    if (session) this.cancelSession(session)
  }

  private cancelSession(session: Session): void {
    if (session.ended) return
    const { id: sessionId } = session
    this.cancelAsks(session)
    if (session.pending.size === 0) return
    session.cancels += 1
    session.cancelling = Promise.all(session.pending)
    // Only prompts still waiting: they see the cancel themselves. The agent's cancel would
    // land on whichever of them reached it next.
    if (session.sent === 0) return
    session.link.agent.cancel({ sessionId }).catch((error) => {
      logger.error('agent cancel failed', { error: String(error) })
    })
  }

  async setConfig(sessionId: string, configId: string, value: string): Promise<boolean> {
    const session = this.live(sessionId)
    if (!session?.configOptions.some((option) => option.id === configId)) return false
    try {
      const response = await session.link.agent.setSessionConfigOption({
        sessionId,
        configId,
        value,
      })
      this.publishConfig(session, response.configOptions)
      return true
    } catch (error) {
      logger.error('agent setting was refused', { error: String(error) })
      return false
    }
  }

  async close(sessionId: string): Promise<void> {
    const session = this.live(sessionId)
    if (session) this.closeSession(session)
  }

  private closeSession(session: Session): void {
    const registered = this.sessions.get(session.id) === session
    this.finish(session, null)
    session.link.kill()
    if (registered && session.hasTab) {
      this.deps.broadcast('terminal:close-tab', { sessionId: session.id })
    }
  }

  async answer(sessionId: string, requestId: string, optionId: string | null): Promise<boolean> {
    const session = this.live(sessionId)
    const open = session?.asks.get(requestId)
    if (!session || !open) return false
    if (optionId === null) return this.settle(session, requestId, { outcome: 'cancelled' })
    if (!open.ask.options.some((option) => option.optionId === optionId)) return false
    return this.settle(session, requestId, { outcome: 'selected', optionId })
  }

  async answerQuestions(
    sessionId: string,
    requestId: string,
    content: AgentQuestionsContent | null
  ): Promise<boolean> {
    const session = this.live(sessionId)
    if (!session) return false
    const response: CreateElicitationResponse =
      content === null ? { action: 'decline' } : { action: 'accept', content }
    return this.settleQuestions(session, requestId, response)
  }

  async runOnce(input: RunAgentOnceInput): Promise<RunAgentOnceResult> {
    const { prompt, timeoutMs = DEFAULT_TIMEOUT_MS, onStarted, ...startInput } = input
    let session: Session
    try {
      session = await this.open(startInput, true)
    } catch (error) {
      logStartFailure(error)
      return { error: 'AGENT_UNAVAILABLE', message: UNAVAILABLE_MESSAGE }
    }
    const reply = collectReply(session)
    // Asked first, so a cancel from `onStarted` finds it.
    const turn = this.promptSession(session, textPrompt(prompt))
    onStarted?.(session.id)
    try {
      // An agent that ignores the cancel is killed by the close below, not waited for.
      const { stopReason } = await withinTime(turn, timeoutMs)
      return { text: reply(), stopReason, sessionId: session.id }
    } catch {
      this.cancelSession(session)
      return { error: 'TIMEOUT', message: timeoutMessage(timeoutMs) }
    } finally {
      this.closeSession(session)
    }
  }

  private async readModelOption(agentId: string): Promise<AgentConfigOption | null> {
    mkdirSync(this.deps.scratchDirectory, { recursive: true })
    try {
      const session = await this.open({ agentId, cwd: this.deps.scratchDirectory }, true)
      const option = session.configOptions.find((candidate) => candidate.id === 'model') ?? null
      this.closeSession(session)
      return option
    } catch (error) {
      logger.error('agent models could not be read', { error: String(error) })
      return null
    }
  }

  models(agentId?: string): Promise<AgentConfigOption | null> {
    const id = agentId ?? this.deps.defaultAgentId()
    const cached = this.modelCache.get(id)
    if (cached) return cached
    const read = this.readModelOption(id).then((option) => {
      if (option === null) this.modelCache.delete(id)
      return option
    })
    this.modelCache.set(id, read)
    return read
  }

  onUpdate(sessionId: string, listener: (update: AgentUpdate) => void): () => void {
    const session = this.live(sessionId)
    return session ? disposer(session.updateListeners, listener) : () => undefined
  }

  onPermission(sessionId: string, listener: (ask: AgentPermissionAsk) => void): () => void {
    const session = this.live(sessionId)
    return session ? disposer(session.permissionListeners, listener) : () => undefined
  }

  onPermissionSettled(
    sessionId: string,
    listener: (settled: AgentPermissionSettled) => void
  ): () => void {
    const session = this.live(sessionId)
    return session ? disposer(session.settledListeners, listener) : () => undefined
  }

  onEnd(sessionId: string, listener: (exitCode: number | null) => void): () => void {
    const session = this.live(sessionId)
    return session ? disposer(session.endListeners, listener) : () => undefined
  }

  openAsks(): Array<AgentPermissionAsk | AgentQuestionsAsk> {
    return [...this.sessions.values()].flatMap((session) => [
      ...[...session.asks.values()].map(({ ask }) => ask),
      ...[...session.questions.values()].map(({ ask }) => ask),
    ])
  }

  setBabysit(sessionId: string, on: boolean): void {
    const session = this.live(sessionId)
    if (!session) return
    this.publishBabysit(session, { ...session.babysit, on })
    notify(this.babysitListeners, { sessionId, cwd: session.cwd, on })
  }

  setBabysitStatus(sessionId: string, status: string | null): void {
    const session = this.live(sessionId)
    if (session) this.publishBabysit(session, { ...session.babysit, status })
  }

  private publishBabysit(session: Session, babysit: AgentBabysit): void {
    session.babysit = babysit
    this.deps.broadcast('agents:babysit', { sessionId: session.id, cwd: session.cwd, ...babysit })
  }

  private publishConfig(session: Session, options: SessionConfigOption[]): void {
    session.configOptions = toConfigOptions(options)
    // A resumed session's history replays before it is open; its options come with the load.
    if (session.replaying) return
    this.deps.broadcast('agents:config', {
      sessionId: session.id,
      configOptions: session.configOptions,
    })
  }

  configOf(sessionId: string): AgentConfigOption[] {
    return this.live(sessionId)?.configOptions ?? []
  }

  babysitOf(sessionId: string): AgentBabysit {
    return this.live(sessionId)?.babysit ?? { on: false, status: null }
  }

  onBabysit(listener: (change: BabysitChange) => void): () => void {
    return disposer(this.babysitListeners, listener)
  }

  onIdle(sessionId: string, listener: () => void): () => void {
    const session = this.live(sessionId)
    return session ? disposer(session.idleListeners, listener) : () => undefined
  }

  readHistory(sessionId: string): AgentUpdate[] {
    return this.deps.log.readHistory(sessionId)
  }

  readTimedHistory(sessionId: string): TimedUpdate[] {
    return this.deps.log.readTimedHistory(sessionId)
  }

  async disposeAll(): Promise<void> {
    await Promise.all([...this.sessions.keys()].map((sessionId) => this.close(sessionId)))
  }
}

export function createAgentService(deps: AgentServiceDeps): AgentService {
  return new AcpAgentService(deps)
}
