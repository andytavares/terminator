/**
 * Client entry for agent-view.spec.ts: mounts the real AgentView behind a stub `electronAPI`, so
 * plain Chromium can lay it out and take keys without Electron. `window.__MOUNT__` shows a fresh
 * view, in its own session, of what the agent has sent: ten open questions, its skills and commands,
 * a new chat offered three long skills,
 * one reply, the same reply with the agent's settings, a long transcript, a long message queued after the turn, or a long turn that still runs. `window.__PUSH__` delivers one more update, as main pushes it.
 */
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { AgentConfigOption, AgentUpdate } from '@terminator/extension-sdk'
import type { AgentQuestionsAsk } from '../../packages/core-shared/src/types/index'
import { AgentView } from '../../packages/core-renderer/src/components/agent/AgentView'
import { useSessionStore } from '../../packages/core-renderer/src/stores/session.store'
import { useChatContextStore } from '../../packages/core-renderer/src/stores/chat-context.store'
import { terminalSessionOf } from '../../packages/test-support/src/renderer-stores'
import { electronApiOf } from '../../packages/test-support/src/electron-api'

declare global {
  interface Window {
    __MOUNT__: (scenario: Scenario) => void
    __SENT__: unknown[]
    __PUSH__: (update: AgentUpdate) => void
  }
}

type Scenario =
  'questions' | 'commands' | 'skills' | 'reply' | 'settings' | 'long' | 'queued' | 'running'

/** Ten single-choice questions with a free-text field each, as Claude's adapter sends them. */
const questions: AgentQuestionsAsk = {
  sessionId: 'agent-questions',
  requestId: 'questions-1',
  message: 'Please answer the following questions.',
  fields: Array.from({ length: 10 }, (_, i) => [
    {
      key: `question_${i}`,
      input: 'one' as const,
      title: `Store ${i + 1}`,
      description: `Question ${i + 1}: which store?`,
      choices: ['Postgres', 'SQLite', 'Redis'].map((value) => ({
        value,
        title: value,
        description: null,
      })),
    },
    {
      key: `question_${i}_custom`,
      input: 'text' as const,
      title: 'Other',
      description: null,
      choices: [],
    },
  ]).flat(),
}

/** The skills and commands in the Claude adapter's shape: no `type` field. */
const commands: AgentUpdate = {
  sessionUpdate: 'available_commands_update',
  availableCommands: [
    {
      name: 'at:research',
      description: 'Turn a brief into a design document',
      input: { hint: 'brief or path' },
    },
    { name: 'compact', description: 'Clear history but keep a summary', input: null },
  ],
}

/** Three skills with descriptions as long as Claude Code sends, each ending in its source tag. */
const longSkills: AgentUpdate = {
  sessionUpdate: 'available_commands_update',
  availableCommands: ['anatomy', 'archify', 'archify-pr'].map((name) => ({
    name,
    description: 'Draws a figure that explains a technical idea. '.repeat(20) + '(user)',
    input: null,
  })),
}

/** A question and the agent's answer, as text a person can select. */
const reply: AgentUpdate[] = [
  { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'Which store?' } },
  {
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: 'Use Postgres for the queue table.' },
  },
  { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'And the cache?' } },
  { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Looking.' } },
]

const setting = (id: string, name: string, choices: string[]): AgentConfigOption => ({
  id,
  name,
  currentValue: choices[0],
  options: choices.map((choice) => ({ value: choice, name: choice })),
})

/** The settings in the Claude adapter's shape, each on its first choice. */
const settings: AgentConfigOption[] = [
  setting('agent', 'Agent', ['Default', 'at:worker']),
  setting('model', 'Model', ['Default (recommended)', 'Opus 5.6']),
  setting('effort', 'Effort', ['Medium', 'Default', 'Low', 'High', 'Xhigh', 'Max']),
]

const say = (sessionUpdate: string, text: string): AgentUpdate => ({
  sessionUpdate,
  content: { type: 'text', text },
})

const readStep = (i: number): AgentUpdate => ({
  sessionUpdate: 'tool_call',
  toolCallId: `read-${i}`,
  title: 'Read',
  kind: 'read',
  status: 'completed',
  rawInput: { file_path: `/r/${i}.ts` },
})

/** Thirty asked-and-answered turns: far taller than the window. */
const longTranscript: AgentUpdate[] = Array.from({ length: 30 }, (_, i) => [
  say('user_message_chunk', `Question ${i}`),
  say('agent_message_chunk', `Answer ${i}. ` + 'A sentence of the answer. '.repeat(30)),
]).flat()

/** One turn far taller than the window: notes between steps, and a command that still runs. */
const longRunningTurn: AgentUpdate[] = [
  say('user_message_chunk', 'Fix the failing build'),
  ...Array.from({ length: 30 }, (_, i) => [
    readStep(i),
    say('agent_message_chunk', `Note ${i}. ` + 'What the agent found. '.repeat(30)),
  ]).flat(),
  {
    sessionUpdate: 'tool_call',
    toolCallId: 'build',
    title: 'npm run build',
    kind: 'execute',
    status: 'in_progress',
    rawInput: { command: 'npm run build' },
  },
]

const never = () => () => {}
const ok = <T,>(data: T) => Promise.resolve({ data })
const sent = <Input, Reply>(input: Input, reply: Reply) => {
  window.__SENT__.push(input)
  return ok(reply)
}
let scenario: Scenario = 'questions'
const asking = (): boolean => scenario === 'questions'
const historyOf = (): AgentUpdate[] =>
  ({
    questions: [],
    commands: [commands],
    skills: [longSkills],
    reply,
    settings: reply,
    long: longTranscript,
    queued: reply,
    running: longRunningTurn,
  })[scenario]
const QUEUED_TEXT =
  'include fixes for environments they never start and produce no logs also the icons in this screen look awful they are huge'
const queueOf = () => (scenario === 'queued' ? [{ text: QUEUED_TEXT.repeat(2) }] : [])
let pushUpdate: (payload: {
  sessionId: string
  update: AgentUpdate
  position: number
  at: number
}) => void = () => {}

window.electronAPI = electronApiOf({
  usage: { recordUse: () => ok(true) },
  agents: {
    history: () => Promise.resolve({ data: historyOf(), at: historyOf().map(() => 0) }),
    openAsks: () => ok(asking() ? [questions] : []),
    answerQuestions: (input) => sent(input, true),
    prompt: (input) => sent(input, { stopReason: 'end_turn' }),
    queueGet: () => ok(queueOf()),
    babysitGet: () => ok({ on: false, status: null }),
    configGet: () => ok(scenario === 'settings' ? settings : []),
    foldersGet: () => ok(null),
    onUpdate: (listener) => {
      pushUpdate = listener
      return () => {}
    },
    onPermission: never,
    onPermissionSettled: never,
    onEnd: never,
    onQueueChanged: never,
    onBabysitChanged: never,
    onConfigChanged: never,
    onFoldersChanged: never,
  },
})

let root: Root | null = null

window.__MOUNT__ = (next) => {
  root?.unmount()
  scenario = next
  window.__SENT__ = []
  const sessionId = `agent-${next}`
  useSessionStore.setState({
    sessions: new Map([
      [
        sessionId,
        terminalSessionOf({
          id: sessionId,
          projectId: 'p1',
          surface: 'agent',
          cwd: '/r',
          agentTurn: next === 'running',
        }),
      ],
    ]),
  })
  if (next === 'skills') useChatContextStore.getState().open(sessionId)
  root = createRoot(document.getElementById('app')!)
  root.render(<AgentView sessionId={sessionId} />)
  let position = historyOf().length
  window.__PUSH__ = (update) => pushUpdate({ sessionId, update, position: position++, at: 0 })
}
