import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { defineChannel, validationError, type ChannelSpec } from '@terminator/extension-sdk'
import { registerInvokeTable, noPayload } from './invoke-table.js'
import { knownAgentStatuses } from '../agents/acp/agent-registry.js'
import { agentService } from '../agents/acp/agent-service-instance.js'
import type { TimedUpdate } from '../agents/acp/agent-log.js'
import {
  AgentAnswerInputSchema,
  AgentAnswerQuestionsInputSchema,
  AgentBabysitInputSchema,
  AgentPromptInputSchema,
  AgentQueueInputSchema,
  AgentSessionInputSchema,
  AgentSetConfigInputSchema,
  AgentSetFoldersInputSchema,
  AgentStartInputSchema,
  AgentSteerInputSchema,
} from '../../../core-shared/src/schemas/agents.schema.js'

// Core-only. The renderer's side of the agents over ACP; the pushes (`agents:update`,
// `agents:permission`, `agents:permission-settled`, `agents:end`, `agents:babysit`, `agents:config`, `agents:folders`) are broadcast
// by the service.

/** Where each chat gets a folder of its own. The system may empty it; a chat keeps its history
 * in the agent log, and the agent keeps its transcript elsewhere. */
const chatsFolder = (): string => join(app.getPath('temp'), 'terminator-chats')

/** `at[i]` is when `data[i]` arrived; `data` alone stays the shape `agent_history` always had. */
function historyReply(history: TimedUpdate[]) {
  return { data: history.map(({ update }) => update), at: history.map(({ at }) => at) }
}

const notRunning = (sessionId: string) => ({
  error: 'NOT_RUNNING',
  message: `No agent session with the id ${sessionId} is running.`,
})

const agentChannels: ChannelSpec[] = [
  defineChannel({
    channel: 'agents:list',
    schema: noPayload,
    invalid: validationError,
    run: async () => ({ data: await agentService().list() }),
  }),
  defineChannel({
    channel: 'agents:known',
    schema: noPayload,
    invalid: validationError,
    run: async () => ({ data: await knownAgentStatuses() }),
  }),
  defineChannel({
    channel: 'agents:start',
    schema: AgentStartInputSchema,
    invalid: validationError,
    run: async (input) => {
      let reason: string | null = null
      const cwd = input.cwd === '~' ? homedir() : input.cwd
      // An agent cannot load a conversation whose folder is gone, so Resume makes it again.
      if (dirname(cwd) === chatsFolder()) mkdirSync(cwd, { recursive: true })
      const onStartFailed = (why: string): void => {
        reason = why
      }
      const data = await agentService().start({ ...input, cwd, onStartFailed })
      return data === null && reason !== null
        ? { error: 'START_FAILED', message: reason }
        : { data }
    },
  }),
  defineChannel({
    channel: 'agents:chat-folder',
    schema: noPayload,
    invalid: validationError,
    run: () => {
      const folder = join(chatsFolder(), randomUUID())
      mkdirSync(folder, { recursive: true })
      return { data: folder }
    },
  }),
  defineChannel({
    channel: 'agents:prompt',
    schema: AgentPromptInputSchema,
    invalid: validationError,
    run: async ({ sessionId, text, images }) =>
      agentService().isLive(sessionId)
        ? { data: await agentService().prompt(sessionId, text, images) }
        : notRunning(sessionId),
  }),
  defineChannel({
    channel: 'agents:steer',
    schema: AgentSteerInputSchema,
    invalid: validationError,
    run: async ({ sessionId, text, images }) => {
      if (!agentService().isLive(sessionId)) return notRunning(sessionId)
      await agentService().steer(sessionId, text, images)
      return { data: true }
    },
  }),
  defineChannel({
    channel: 'agents:queue-get',
    schema: AgentSessionInputSchema,
    invalid: validationError,
    run: ({ sessionId }) => ({ data: agentService().queueOf(sessionId) }),
  }),
  defineChannel({
    channel: 'agents:queue-set',
    schema: AgentQueueInputSchema,
    invalid: validationError,
    run: ({ sessionId, messages }) => {
      agentService().queueSet(sessionId, messages)
      return { data: true }
    },
  }),
  defineChannel({
    channel: 'agents:set-babysit',
    schema: AgentBabysitInputSchema,
    invalid: validationError,
    run: ({ sessionId, on }) => {
      agentService().setBabysit(sessionId, on)
      return { data: true }
    },
  }),
  defineChannel({
    channel: 'agents:babysit-get',
    schema: AgentSessionInputSchema,
    invalid: validationError,
    run: ({ sessionId }) => ({ data: agentService().babysitOf(sessionId) }),
  }),
  defineChannel({
    channel: 'agents:config-get',
    schema: AgentSessionInputSchema,
    invalid: validationError,
    run: ({ sessionId }) => ({ data: agentService().configOf(sessionId) }),
  }),
  defineChannel({
    channel: 'agents:cancel',
    schema: AgentSessionInputSchema,
    invalid: validationError,
    run: ({ sessionId }) => {
      agentService().cancel(sessionId)
      return { data: true }
    },
  }),
  defineChannel({
    channel: 'agents:answer',
    schema: AgentAnswerInputSchema,
    invalid: validationError,
    run: async ({ sessionId, requestId, optionId }) => ({
      data: await agentService().answer(sessionId, requestId, optionId),
    }),
  }),
  defineChannel({
    channel: 'agents:answer-questions',
    schema: AgentAnswerQuestionsInputSchema,
    invalid: validationError,
    run: async ({ sessionId, requestId, content }) => ({
      data: await agentService().answerQuestions(sessionId, requestId, content),
    }),
  }),
  defineChannel({
    channel: 'agents:set-config',
    schema: AgentSetConfigInputSchema,
    invalid: validationError,
    run: async ({ sessionId, configId, value }) => ({
      data: await agentService().setConfig(sessionId, configId, value),
    }),
  }),
  defineChannel({
    channel: 'agents:folders-get',
    schema: AgentSessionInputSchema,
    invalid: validationError,
    run: ({ sessionId }) => ({ data: agentService().foldersOf(sessionId) }),
  }),
  defineChannel({
    channel: 'agents:set-folders',
    schema: AgentSetFoldersInputSchema,
    invalid: validationError,
    run: async ({ sessionId, additionalDirectories }) => {
      const result = await agentService().setFolders(sessionId, additionalDirectories)
      return result === true ? { data: true } : { error: 'FOLDERS_FAILED', message: result }
    },
  }),
  defineChannel({
    channel: 'agents:close',
    schema: AgentSessionInputSchema,
    invalid: validationError,
    run: async ({ sessionId }) => {
      await agentService().close(sessionId)
      return { data: true }
    },
  }),
  defineChannel({
    channel: 'agents:history',
    schema: AgentSessionInputSchema,
    invalid: validationError,
    run: ({ sessionId }) => historyReply(agentService().readTimedHistory(sessionId)),
  }),
  defineChannel({
    channel: 'agents:open-asks',
    schema: noPayload,
    invalid: validationError,
    run: () => ({ data: agentService().openAsks() }),
  }),
]

export function registerAgentsHandlers(): void {
  registerInvokeTable(agentChannels)
}
