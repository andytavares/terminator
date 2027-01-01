import {
  agent,
  methods,
  ndJsonStream,
  type AgentApp,
  type AgentContext,
  type CreateElicitationRequest,
  type CreateElicitationResponse,
  type PromptRequest,
  type PromptResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionNotification,
  type SetSessionModeRequest,
  RequestError,
} from '@agentclientprotocol/sdk/unstable'
import { availableAdapterModes } from '../../../../../test-support/src/acp-modes'
import { connectClient } from '../../../../src/agents/acp/agent-connection'
import type { AgentCalls, AgentClient, AgentLink } from '../../../../src/agents/acp/agent-service'

/** The calls the agent makes on the client. */
interface ToClient {
  sessionUpdate(params: SessionNotification): Promise<void>
  requestPermission(params: RequestPermissionRequest): Promise<RequestPermissionResponse>
  createElicitation(params: CreateElicitationRequest): Promise<CreateElicitationResponse>
  /** Says the agent started or stopped working, as Claude's adapter forwards it. */
  turnState(state: 'running' | 'requires_action' | 'idle'): Promise<void>
}

export interface FakeAgent {
  /** Every request the client made, in order. */
  calls: Array<{ method: string; params: unknown }>
  /** The agent's end of the connection: it sends updates and asks for permission. */
  toClient: ToClient
  killed: boolean
  /** Ends the process as if it had exited. */
  exit(code: number | null): void
  /** Ends the connection's stream, as a dying process does before its exit is seen. */
  disconnect(): void
  /** What the agent does while it loads a session, before it answers; by default nothing. */
  onLoad: () => Promise<void>
  /** What a prompt does; by default it ends the turn at once. */
  onPrompt: (params: PromptRequest) => Promise<PromptResponse>
  /** Errors the agent answers a request with instead of succeeding. */
  failures: {
    newSession?: Error
    setSessionMode?: Error
    resumeSession?: Error
    deleteSession?: Error
  }
  /** Settles when the client cancels. */
  cancelled: Promise<void>
  /** The value each select option holds now, by id; a setting the client makes lands here. */
  values: Record<string, string>
  /** What the agent advertises in its `initialize` response. */
  advertised: Advertised
  /** How the agent answers `_session/steering`; by default the text joins the running turn. */
  onSteer: (params: unknown) => Promise<{ outcome: string }>
}

export interface Advertised {
  image: boolean
  steering: boolean
  /** Whether it takes `additionalDirectories` beside `cwd`; by default it does not. */
  additionalDirectories?: boolean
  /** Whether it copies a conversation with `session/fork`; by default it does not. */
  fork?: boolean
  /** Whether it deletes a conversation with `session/delete`; by default it does not. */
  delete?: boolean
}

export const SESSION_ID = 'session-1'
/** The conversation `session/fork` answers. */
export const FORK_ID = 'fork-1'

const CONFIG_OPTIONS = [
  {
    id: 'mode',
    name: 'Mode',
    type: 'select' as const,
    currentValue: 'auto',
    options: [
      { value: 'auto', name: 'Auto' },
      { value: 'default', name: 'Default' },
    ],
  },
  {
    id: 'model',
    name: 'Model',
    type: 'select' as const,
    currentValue: 'opus',
    options: [
      { group: 'g', name: 'Group', options: [{ value: 'opus', name: 'Opus' }] },
      { group: 'h', name: 'Other', options: [{ value: 'haiku', name: 'Haiku' }] },
    ],
  },
  { id: 'fast', name: 'Fast', type: 'boolean' as const, currentValue: false },
]

/** The options as this agent holds them: the defaults, with the values the client set. */
const optionsOf = (fake: FakeAgent) =>
  CONFIG_OPTIONS.map((option) =>
    option.type === 'select' && option.id in fake.values
      ? { ...option, currentValue: fake.values[option.id] }
      : option
  )

function configOptionsAnswer(fake: FakeAgent) {
  return async ({ configId, value }: { configId: string; value: unknown }) => {
    if (typeof value === 'string') fake.values[configId] = value
    return { configOptions: optionsOf(fake) }
  }
}

function initializeAnswer(advertised: Advertised) {
  return {
    protocolVersion: 1,
    agentCapabilities: {
      promptCapabilities: { image: advertised.image },
      sessionCapabilities: {
        ...(advertised.additionalDirectories ? { additionalDirectories: {} } : {}),
        ...(advertised.fork ? { fork: {} } : {}),
        ...(advertised.delete ? { delete: {} } : {}),
      },
    },
    _meta: advertised.steering ? { steering: { supported: true } } : undefined,
  }
}

async function extAnswer(fake: FakeAgent, method: string, params: Record<string, unknown>) {
  fake.calls.push({ method, params })
  return method === '_session/steering' ? fake.onSteer(params) : {}
}

type Recorder = <P, R>(method: string, answer: (params: P) => R) => (context: { params: P }) => R

/** Wraps an answer so the request is recorded before it is answered. */
function recorderFor(fake: FakeAgent): Recorder {
  return (method, answer) =>
    ({ params }) => {
      fake.calls.push({ method, params })
      return answer(params)
    }
}

/** The agent's answer to a mode change. */
function setModeAnswer(fake: FakeAgent) {
  return async ({ modeId }: SetSessionModeRequest) => {
    if (fake.failures.setSessionMode) throw fake.failures.setSessionMode
    // As the adapter answers over ACP: its plain Error becomes an internal error with details.
    if (!availableAdapterModes().includes(modeId))
      throw RequestError.internalError({
        details: `Mode ${modeId} is not available in this session`,
      })
    return {}
  }
}

/** The agent's answers to the session requests: open, load, mode and settings. */
function withSessionHandlers(app: AgentApp, fake: FakeAgent, recorded: Recorder): AgentApp {
  return app
    .onRequest(
      methods.agent.session.new,
      recorded('newSession', async () => {
        if (fake.failures.newSession) throw fake.failures.newSession
        return { sessionId: SESSION_ID, configOptions: optionsOf(fake) }
      })
    )
    .onRequest(
      methods.agent.session.load,
      recorded('loadSession', async () => {
        await fake.onLoad()
        return { configOptions: optionsOf(fake) }
      })
    )
    .onRequest(methods.agent.session.setMode, recorded('setSessionMode', setModeAnswer(fake)))
    .onRequest(
      methods.agent.session.setConfigOption,
      recorded('setSessionConfigOption', configOptionsAnswer(fake))
    )
}

/** The agent's answers about a copy of a conversation, which is not live until it is resumed. */
function withForkHandlers(app: AgentApp, fake: FakeAgent, recorded: Recorder): AgentApp {
  return app
    .onRequest(
      methods.agent.session.fork,
      recorded('forkSession', async () => ({ sessionId: FORK_ID }))
    )
    .onRequest(
      methods.agent.session.resume,
      recorded('resumeSession', async () => {
        if (fake.failures.resumeSession) throw fake.failures.resumeSession
        return { configOptions: optionsOf(fake) }
      })
    )
    .onRequest(
      methods.agent.session.delete,
      recorded('deleteSession', async () => {
        if (fake.failures.deleteSession) throw fake.failures.deleteSession
        return {}
      })
    )
}

/** The agent's answers to the client's requests; each request is recorded first. */
function agentHandlers(fake: FakeAgent, cancel: () => void): AgentApp {
  const recorded = recorderFor(fake)
  const app = agent()
    .onRequest(
      methods.agent.initialize,
      recorded('initialize', async () => initializeAnswer(fake.advertised))
    )
    .onRequest(methods.agent.authenticate, async () => ({}))
    .onRequest(
      methods.agent.session.prompt,
      recorded('prompt', (params: PromptRequest) => fake.onPrompt(params))
    )
    .onNotification(
      methods.agent.session.cancel,
      recorded('cancel', async () => cancel())
    )
    .onRequest('*', ({ method, params }) =>
      extAnswer(fake, method, params as Record<string, unknown>)
    )
  return withForkHandlers(withSessionHandlers(app, fake, recorded), fake, recorded)
}

function toClientOf(client: AgentContext): ToClient {
  return {
    sessionUpdate: (params) => client.notify(methods.client.session.update, params),
    requestPermission: (params) => client.request(methods.client.session.requestPermission, params),
    createElicitation: (params) => client.request(methods.client.elicitation.create, params),
    turnState: (state) =>
      client.notify('_claude/sdkMessage', {
        sessionId: SESSION_ID,
        message: { type: 'system', subtype: 'session_state_changed', state },
      }),
  }
}

function newFake(
  failures: FakeAgent['failures'],
  advertised: Advertised
): { fake: FakeAgent; agentStream: ReturnType<typeof ndJsonStream> } {
  const toAgent = new TransformStream<Uint8Array, Uint8Array>()
  const toClient = new TransformStream<Uint8Array, Uint8Array>()
  let signalCancel: () => void = () => undefined
  const fake: FakeAgent = {
    calls: [],
    killed: false,
    failures,
    advertised,
    values: {},
    onSteer: async () => ({ outcome: 'steered' }),
    onLoad: async () => undefined,
    exit: () => undefined,
    disconnect: () => undefined,
    onPrompt: async () => ({ stopReason: 'end_turn' }),
    cancelled: new Promise((resolve) => (signalCancel = resolve)),
    toClient: undefined as never, // Set below, from the connection the fake's handlers serve.
  }
  const connection = agentHandlers(fake, signalCancel).connect(
    ndJsonStream(toClient.writable, toAgent.readable)
  )
  fake.toClient = toClientOf(connection.client)
  return { fake, agentStream: ndJsonStream(toAgent.writable, severable(fake, toClient.readable)) }
}

/** The stream the agent writes to the client, which `fake.disconnect()` ends. */
function severable(
  fake: FakeAgent,
  written: ReadableStream<Uint8Array>
): ReadableStream<Uint8Array> {
  const stream = new TransformStream<Uint8Array, Uint8Array>({
    start: (controller) => void (fake.disconnect = () => controller.terminate()),
  })
  void written.pipeTo(stream.writable).catch(() => undefined)
  return stream.readable
}

/** The process the service sees: its exit is `fake.exit`, its kill marks `fake.killed`. */
function linkTo(fake: FakeAgent, calls: AgentCalls): AgentLink {
  const exitListeners: Array<(code: number | null) => void> = []
  fake.exit = (code) => exitListeners.forEach((listener) => listener(code))
  return {
    agent: calls,
    onExit: (listener) => void exitListeners.push(listener),
    kill: () => void (fake.killed = true),
    stderrTail: () => '',
  }
}

/** A `connect` for the service whose agent runs in memory, over two streams, with no process.
 * `firstAgent` settles when the first agent is started. */
export function fakeConnector(
  failures: FakeAgent['failures'] = {},
  advertised: Advertised = { image: true, steering: true }
): {
  connect(request: { agentId: string; client: AgentClient }): Promise<AgentLink>
  agents: FakeAgent[]
  firstAgent: Promise<FakeAgent>
  /** Called with each agent as it is started, before the service talks to it. */
  onConnect: (fake: FakeAgent) => void
} {
  const agents: FakeAgent[] = []
  let announce: (fake: FakeAgent) => void = () => undefined
  const firstAgent = new Promise<FakeAgent>((resolve) => (announce = resolve))
  async function connect({ client }: { agentId: string; client: AgentClient }): Promise<AgentLink> {
    const { fake, agentStream } = newFake(failures, advertised)
    agents.push(fake)
    announce(fake)
    connector.onConnect(fake)
    return linkTo(fake, connectClient(client, agentStream))
  }
  const connector = {
    connect,
    agents,
    firstAgent,
    onConnect: (_fake: FakeAgent): void => undefined,
  }
  return connector
}
