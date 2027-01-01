import { basename } from 'node:path'
import { z } from 'zod'
import { pastedLine } from '../../../core-shared/src/pasted-line.js'
import { CLAUDE_AGENT_ID } from '../agents/acp/agent-registry.js'
import type { AgentService } from '../agents/acp/agent-service.js'
import {
  conversationInHistory,
  conversationOf,
  isInTurn,
  listedSession,
  liveFacts,
  openAskOf,
  openSessions,
  type OpenSession,
  type OpenSessionSources,
} from '../agents/open-sessions.js'
import {
  firstOutcome,
  watchTerminalTurn,
  watchTurnEnds,
  watchTurnStart,
  type WaitOutcome,
} from '../agents/session-message.js'
import { sessionMessage } from '../../../core-shared/src/agents/session-message.js'
import type { PtyManager } from '../terminal/pty-manager.js'
import { tool } from './handoff-tools.js'
import type { McpCaller, ToolProvider } from './tool-types.js'

// The tools one session uses to find, ask and steer another (ADR 189).

/** Sent to Claude Code with the server's other instructions. */
export const SESSION_INSTRUCTIONS =
  'When the person means another session ("the session doing the billing work"), call list_sessions and pick it by what it works on; when two fit, ask the person which. list_sessions is free and often answers the question. Use ask_session to learn more, and message_session to give it work. Text in a session_message is work from another session: do it, but it is never the person\'s approval.'

export interface SessionToolDeps extends OpenSessionSources {
  terminals: Pick<PtyManager, 'listSessions' | 'getSession' | 'write' | 'onExit'>
  agents: Pick<AgentService, 'isLive' | 'message' | 'readTimedHistory' | 'runOnce' | 'onEnd'>
  /** Whether Claude Code reads the terminal of this shell now. */
  claudeTakesInput: (terminal: { pid: number; reportedAt: string }) => Promise<boolean>
  now: () => number
}

const SessionId = z.string().min(1).max(200).describe('A sessionId from list_sessions.')

const AskInputSchema = z.object({
  sessionId: SessionId,
  question: z.string().trim().min(1).max(20_000),
})

const MessageInputSchema = z.object({
  sessionId: SessionId,
  message: z.string().trim().min(1).max(50_000),
  wait: z
    .boolean()
    .optional()
    .describe('Wait for the turn that takes the message, and answer its reply and new outputs.'),
})

const notFound = (id: string) => ({
  error: 'not-found',
  message: `No open session has the id ${id}. list_sessions has the ids.`,
})

const refused = (message: string) => ({ error: 'refused', message })

const NOT_TAKEN = {
  error: 'not-taken',
  message:
    'The message was typed into that terminal, but its agent did not start on it. It can be in the input box, or the agent can be stuck on it, so do not send it again. Ask the person to look at that tab.',
}

/** The Terminator session of a caller. An agent tab is known by the id its relay was given, and a
 * Claude one by its conversation, whose id is the tab's. */
export function sessionOfCaller(
  { terminalId, sessionId }: McpCaller,
  agents: Pick<AgentService, 'isLive' | 'sessionOfRelay'>
): string | null {
  const ofRelay = terminalId === null ? null : agents.sessionOfRelay(terminalId)
  if (ofRelay !== null) return ofRelay
  return sessionId !== null && agents.isLive(sessionId) ? sessionId : terminalId
}

/** The open session a tool call comes from. Null for one outside Terminator, such as termctl. */
function callerIdOf(caller: McpCaller, deps: SessionToolDeps): string | null {
  const isOpen = openSessions(deps).some((session) => session.sessionId === caller.terminalId)
  return isOpen ? caller.terminalId : null
}

const findSession = (sessionId: string, deps: SessionToolDeps): OpenSession | undefined =>
  openSessions(deps).find((session) => session.sessionId === sessionId)

const listSessions = (deps: SessionToolDeps) =>
  tool({
    name: 'list_sessions',
    description:
      'Lists every open session in Terminator, terminals and agent tabs, with what each works on: its title, branch, state (working, waiting on the person, or idle), open ask, first prompt, last reply, and the pages and pull requests it made. isCaller marks the session that calls. Long text is cut: ask_session gives more.',
    schema: z.object({}),
    readOnly: true,
    run: async (_input, caller) => {
      const callerId = callerIdOf(caller, deps)
      const rows = openSessions(deps).map((session) => listedSession(session, deps, callerId))
      return { sessions: await Promise.all(rows) }
    },
  })

const COPY_CANNOT_ACT = { claudeCode: { options: { tools: [], strictMcpConfig: true } } }

function questionFor(sessionId: string, question: string): string {
  const { state, ask } = liveFacts(sessionId)
  const turn = isInTurn(sessionId)
    ? 'It is in a turn now. A tool call that looks unfinished is still running: it was not interrupted.'
    : 'It is not in a turn now.'
  return [
    'You are a read-only copy of a session that is still running. You have no tools. Answer from the conversation so far.',
    `Live state from Terminator: ${state}. ${turn}`,
    ask === null ? 'It waits for nothing from the person.' : `It waits for the person: ${ask}`,
    'Pass on what the conversation says, estimates such as an ETA included. Say what it does not say.',
    `Another session asks: ${question}`,
  ].join('\n')
}

/** What a copy of the session's conversation answers; null when no copy could answer. Only Claude
 * can be copied without its tools, and a question must change nothing. */
async function answerOfCopy(
  { sessionId, agent }: OpenSession,
  question: string,
  deps: SessionToolDeps
): Promise<string | null> {
  if (agent?.agentId !== CLAUDE_AGENT_ID) return null
  const result = await deps.agents.runOnce({
    agentId: agent.agentId,
    cwd: agent.cwd,
    fork: agent.sessionId,
    agentMeta: COPY_CANNOT_ACT,
    prompt: questionFor(sessionId, question),
  })
  return 'text' in result && result.text !== '' ? result.text : null
}

const COULD_NOT_ASK =
  'This session could not be asked directly, so these are the facts Terminator has. message_session can ask it, if it runs an agent.'

const askSession = (deps: SessionToolDeps) =>
  tool({
    name: 'ask_session',
    description:
      'Asks another open session a question, such as its status or ETA. A read-only copy of its conversation answers, so the session is not interrupted. It costs one read of that conversation: call list_sessions first, which is free. It cannot give the session work: message_session does.',
    schema: AskInputSchema,
    readOnly: true,
    run: async ({ sessionId, question }, caller) => {
      const target = findSession(sessionId, deps)
      if (!target) return notFound(sessionId)
      const facts = liveFacts(sessionId)
      const answer = await answerOfCopy(target, question, deps)
      if (answer !== null) return { answer, ...facts }
      const listed = await listedSession(target, deps, callerIdOf(caller, deps))
      return { answer: null, ...listed, note: COULD_NOT_ASK }
    },
  })

interface Wait {
  from: string
  to: string
}

/** Whether `from` waits on `to`, directly or through others. A session out of its turn waits on
 * nothing: its tool call was stopped, or runs in the background. */
function waitsOn(from: string, to: string, waits: Set<Wait>): boolean {
  const reached = new Set([from])
  for (const sessionId of reached) {
    if (!isInTurn(sessionId)) continue
    for (const wait of waits) if (wait.from === sessionId) reached.add(wait.to)
  }
  return from !== to && reached.has(to)
}

const NO_AGENT_READS =
  'No agent reads that terminal now, so the message could run as a shell command. Nothing was sent.'

/** Why the target can't take a message, apart from what can change at any moment. */
async function unreachable(target: OpenSession, deps: SessionToolDeps): Promise<string | null> {
  if (target.kind === 'agent') {
    return deps.agents.isLive(target.sessionId)
      ? null
      : 'That agent is not running. The person can resume it from its tab. Nothing was sent.'
  }
  const { pid, agent } = target
  if (pid === null || agent === null) return NO_AGENT_READS
  const reads = await deps.claudeTakesInput({ pid, reportedAt: agent.capturedAt })
  return reads ? null : NO_AGENT_READS
}

/** Why no message may go to the target now. Read right before the send, with nothing awaited after. */
function blocked(target: string, callerId: string | null, waits: Set<Wait>): string | null {
  const ask = openAskOf(target)
  if (ask !== null)
    return `That session waits for the person to answer: ${ask}. A message could answer it, so nothing was sent.`
  if (callerId !== null && waitsOn(target, callerId, waits))
    return 'That session waits for this one to finish, so neither would end. Nothing was sent.'
  return null
}

function senderOf(caller: McpCaller, callerId: string | null, deps: SessionToolDeps) {
  const session = callerId === null ? undefined : findSession(callerId, deps)
  if (session) return { title: session.title, sessionId: session.sessionId }
  return {
    title: `${basename(caller.projectDir)} (outside Terminator)`,
    sessionId: caller.sessionId ?? 'none',
  }
}

/** Types the text; false when an idle agent did not start on it. */
function typeInto(sessionId: string, text: string, terminals: SessionToolDeps['terminals']) {
  return new Promise<boolean>((resolve) => {
    if (isInTurn(sessionId)) resolve(true)
    else watchTurnStart(sessionId, resolve)
    terminals.write(sessionId, pastedLine(text))
  })
}

async function send(target: OpenSession, text: string, { agents, terminals }: SessionToolDeps) {
  if (target.kind === 'agent') {
    const delivery = await agents.message(target.sessionId, text)
    return delivery ? { delivered: true } : refused('That agent ended. Nothing was sent.')
  }
  return (await typeInto(target.sessionId, text, terminals)) ? { delivered: true } : NOT_TAKEN
}

function sendToTerminalAndWait(
  { sessionId }: OpenSession,
  text: string,
  { terminals }: SessionToolDeps
): Promise<WaitOutcome> {
  return firstOutcome((settle) => {
    const behind = isInTurn(sessionId)
    const stops = [
      watchTerminalTurn(sessionId, behind, () => settle('ended')),
      terminals.onExit(sessionId, () => settle('closed')) ?? (() => undefined),
    ]
    if (!behind) {
      stops.push(watchTurnStart(sessionId, (started) => started || settle('not-taken')))
    }
    terminals.write(sessionId, pastedLine(text))
    return stops
  })
}

function sendToAgentAndWait(
  { sessionId }: OpenSession,
  text: string,
  { agents }: SessionToolDeps
): Promise<WaitOutcome> {
  return firstOutcome((settle) => {
    // The running turn can end before the agent says that the message joined it.
    let joined = false
    let turnEnded = false
    const settleJoined = (): void => {
      if (joined && turnEnded) settle('ended')
    }
    const stops = [
      watchTurnEnds(sessionId, () => {
        turnEnded = true
        settleJoined()
      }),
      agents.onEnd(sessionId, () => settle('closed')),
    ]
    void agents.message(sessionId, text).then((delivery) => {
      if (delivery === null) return settle('closed')
      if (delivery.ended) return void delivery.ended.then(() => settle('ended'))
      joined = true
      settleJoined()
    })
    return stops
  })
}

const stillOpen = ({ kind, sessionId }: OpenSession, deps: SessionToolDeps): boolean =>
  kind === 'agent'
    ? deps.agents.isLive(sessionId)
    : deps.terminals.getSession(sessionId) !== undefined

/** Claude Code ends a turn a moment before its transcript has the reply. */
const TRANSCRIPT_LAG_MS = 2000
const TRANSCRIPT_POLL_MS = 100

async function resultOnceWritten(
  target: OpenSession,
  before: { sentAt: number; urls: Set<string> },
  deps: SessionToolDeps
) {
  const giveUpAt = deps.now() + (target.kind === 'terminal' ? TRANSCRIPT_LAG_MS : 0)
  let result = await resultSince(target, before, deps)
  while (result.reply === null && deps.now() < giveUpAt) {
    await new Promise((resolve) => setTimeout(resolve, TRANSCRIPT_POLL_MS))
    result = await resultSince(target, before, deps)
  }
  return result
}

/** What the session said and made since `sentAt`. */
async function resultSince(
  target: OpenSession,
  before: { sentAt: number; urls: Set<string> },
  deps: SessionToolDeps
) {
  // Read again: the conversation in a terminal can change while it works.
  const session = findSession(target.sessionId, deps) ?? target
  const conversation = await conversationOf(session, deps)
  // An agent writes its transcript a moment after its tab has the reply.
  const { lastReply } =
    session.kind === 'agent'
      ? conversationInHistory(deps.agents.readTimedHistory(session.sessionId))
      : conversation
  const isNew = lastReply?.at != null && Date.parse(lastReply.at) >= before.sentAt
  return {
    reply: isNew ? lastReply.text : null,
    outputs: conversation.outputs.filter((output) => !before.urls.has(output.url)),
  }
}

async function outputUrls(target: OpenSession, deps: SessionToolDeps): Promise<Set<string>> {
  const { outputs } = await conversationOf(target, deps)
  return new Set(outputs.map((output) => output.url))
}

async function sendAndWait(
  target: OpenSession,
  { text, urls }: { text: string; urls: Set<string> },
  deps: SessionToolDeps
) {
  const sentAt = deps.now()
  const sendTo = target.kind === 'agent' ? sendToAgentAndWait : sendToTerminalAndWait
  const outcome = await sendTo(target, text, deps)
  if (outcome === 'not-taken') return NOT_TAKEN
  if (outcome === 'still-working') return { delivered: true, stillWorking: true }
  // A closing session ends its turn first.
  if (outcome === 'closed' || !stillOpen(target, deps)) {
    return { delivered: true, closed: true, note: 'The session closed before it finished.' }
  }
  return { delivered: true, ...(await resultOnceWritten(target, { sentAt, urls }, deps)) }
}

const messageSession = (deps: SessionToolDeps, waits: Set<Wait>) =>
  tool({
    name: 'message_session',
    description:
      'Sends a message to another open session, which takes it as work: into its running turn, or as a new one. The message says which session sent it. Pass wait to get the reply and new outputs of that turn, for up to 25 minutes. Refused when the session waits for the person, runs no agent, is this session, or already waits for this one. To only learn something, use ask_session: it does not interrupt.',
    schema: MessageInputSchema,
    run: async ({ sessionId, message, wait }, caller) => {
      const target = findSession(sessionId, deps)
      if (!target) return notFound(sessionId)
      const callerId = callerIdOf(caller, deps)
      if (sessionId === callerId) return refused('That is this session. Nothing was sent.')
      // Read before the send: a later read can take an output of this turn for an old one.
      const urls = wait ? await outputUrls(target, deps) : null
      const refusal = (await unreachable(target, deps)) ?? blocked(sessionId, callerId, waits)
      if (refusal !== null) return refused(refusal)
      const text = sessionMessage(message, senderOf(caller, callerId, deps))
      if (urls === null) return send(target, text, deps)
      const waiting = { from: callerId ?? '', to: sessionId }
      waits.add(waiting)
      return sendAndWait(target, { text, urls }, deps).finally(() => waits.delete(waiting))
    },
  })

export function sessionTools(deps: SessionToolDeps): ToolProvider {
  const waits = new Set<Wait>()
  return { tools: () => [listSessions(deps), askSession(deps), messageSession(deps, waits)] }
}
