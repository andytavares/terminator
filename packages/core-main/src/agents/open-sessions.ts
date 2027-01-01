import type { SessionInfo } from '@terminator/extension-sdk'
import type {
  AgentConversation,
  AgentOutput,
  SessionRecord,
  SessionSnapshot,
} from '../../../core-shared/src/types/index.js'
import type { TimedUpdate } from './acp/agent-log.js'
import { currentTurns } from './agent-turns.js'
import { currentAsks } from './ask-watcher.js'
import { readTranscriptUsage } from './transcript-usage.js'

// The sessions open now, and what each one's agent was asked, said and made.

const LISTED_TEXT_CHARS = 300

export interface OpenSessionSources {
  records: () => SessionRecord[]
  terminals: { listSessions(): SessionInfo[] }
  /** Where a terminal with no record lives. */
  snapshotFor: (sessionId: string) => SessionSnapshot | null
  agents: { readTimedHistory(sessionId: string): TimedUpdate[] }
}

export interface OpenSession {
  sessionId: string
  kind: 'terminal' | 'agent'
  title: string
  workspace: string | null
  project: string | null
  branch: string | null
  cwd: string
  agent: AgentConversation | null
  outputs: AgentOutput[]
  startedAt: string
  /** The terminal's shell; null for an agent tab. */
  pid: number | null
}

interface Reply {
  text: string
  at: string | null
}

interface Conversation {
  firstPrompt: string | null
  lastReply: Reply | null
  lastActivity: string | null
  outputs: AgentOutput[]
}

const NOTHING_SAID: Conversation = {
  firstPrompt: null,
  lastReply: null,
  lastActivity: null,
  outputs: [],
}

type Place = SessionSnapshot & Partial<Pick<SessionRecord, 'agent' | 'outputs'>>

function openSession(
  place: Place,
  { kind, cwd, pid }: Pick<OpenSession, 'kind' | 'cwd' | 'pid'>
): OpenSession {
  const { agent = null, outputs = [] } = place
  return {
    sessionId: place.sessionId,
    kind,
    title: place.tabTitle,
    workspace: place.workspaceName,
    project: place.projectName,
    branch: agent?.branch ?? place.branch,
    cwd: agent?.cwd ?? cwd,
    agent,
    outputs,
    startedAt: place.startedAt,
    pid,
  }
}

/** A terminal counts while its shell runs, with or without a record; an agent tab, until its record closes. */
export function openSessions(sources: OpenSessionSources): OpenSession[] {
  const open = sources.records().filter((record) => record.closedAt === undefined)
  const terminals = sources.terminals.listSessions().flatMap((terminal) => {
    const { sessionId, cwd, pid } = terminal
    const place =
      open.find((record) => record.sessionId === sessionId) ?? sources.snapshotFor(sessionId)
    return place ? [openSession(place, { kind: 'terminal', cwd, pid })] : []
  })
  const tabs = open.flatMap((record) =>
    record.agent?.transport === 'acp'
      ? [openSession(record, { kind: 'agent', cwd: record.agent.cwd, pid: null })]
      : []
  )
  return [...terminals, ...tabs]
}

export const isInTurn = (sessionId: string): boolean =>
  currentTurns().some((turn) => turn.sessionId === sessionId && turn.inTurn)

export const openAskOf = (sessionId: string): string | null =>
  currentAsks().find((open) => open.sessionId === sessionId)?.ask.message ?? null

function stateOf(sessionId: string): 'working' | 'waiting' | 'idle' {
  if (currentAsks().some((open) => open.sessionId === sessionId)) return 'waiting'
  return isInTurn(sessionId) ? 'working' : 'idle'
}

/** The live facts of a session: whether it works or waits, and on what. */
export const liveFacts = (sessionId: string) => ({
  state: stateOf(sessionId),
  ask: openAskOf(sessionId),
})

const textIn = ({ update }: TimedUpdate): string => {
  const { text } = (update.content ?? {}) as { text?: unknown }
  return typeof text === 'string' ? text : ''
}

/** The agent's last run of text: a prompt or a tool call starts a new one. */
function lastReplyIn(history: TimedUpdate[]): Reply | null {
  let reply: Reply | null = null
  let continues = false
  for (const entry of history) {
    const kind = entry.update.sessionUpdate
    if (kind === 'agent_message_chunk') {
      const text: string = (continues && reply ? reply.text : '') + textIn(entry)
      reply = { text, at: new Date(entry.at).toISOString() }
      continues = true
    } else if (kind === 'user_message_chunk' || kind === 'tool_call') continues = false
  }
  return reply
}

/** An agent tab's conversation as Terminator itself recorded it, with nothing of what it made. */
export function conversationInHistory(history: TimedUpdate[]): Conversation {
  const prompt = history.find((entry) => entry.update.sessionUpdate === 'user_message_chunk')
  const last = history.at(-1)
  return {
    firstPrompt: prompt ? textIn(prompt) : null,
    lastReply: lastReplyIn(history),
    lastActivity: last ? new Date(last.at).toISOString() : null,
    outputs: [],
  }
}

async function conversationInTranscript(transcriptPath: string): Promise<Conversation | null> {
  try {
    const usage = await readTranscriptUsage(transcriptPath)
    const { firstUserPrompt: firstPrompt, lastReply, lastTimestamp: lastActivity, outputs } = usage
    return { firstPrompt, lastReply, lastActivity, outputs }
  } catch {
    return null // Not written yet, or deleted by its agent.
  }
}

/** What the session's agent was asked, said and made: from its transcript, else from an agent
 * tab's own history. */
export async function conversationOf(
  session: OpenSession,
  { agents }: Pick<OpenSessionSources, 'agents'>
): Promise<Conversation> {
  const transcriptPath = session.agent?.transcriptPath
  const read = transcriptPath ? await conversationInTranscript(transcriptPath) : null
  if (read) return read
  if (session.kind === 'terminal') return NOTHING_SAID
  return conversationInHistory(agents.readTimedHistory(session.sessionId))
}

const cut = (text: string | null | undefined): string | null =>
  text && text.length > LISTED_TEXT_CHARS ? `${text.slice(0, LISTED_TEXT_CHARS)}…` : (text ?? null)

/** One row of the session list. Long text is cut, so the whole list stays small. */
export async function listedSession(
  session: OpenSession,
  sources: OpenSessionSources,
  callerId: string | null
) {
  const conversation = await conversationOf(session, sources)
  const { sessionId, kind, title, workspace, project, branch, cwd, outputs } = session
  const { state, ask } = liveFacts(sessionId)
  return {
    sessionId,
    kind,
    agent: session.agent?.agentId ?? null,
    title,
    workspace,
    project,
    branch,
    cwd,
    state,
    ask: cut(ask),
    firstPrompt: cut(conversation.firstPrompt),
    lastReply: cut(conversation.lastReply?.text),
    outputs: outputs.length > 0 ? outputs : conversation.outputs,
    lastActivity: conversation.lastActivity ?? session.startedAt,
    isCaller: sessionId === callerId,
  }
}
