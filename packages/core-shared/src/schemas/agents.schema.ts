import { z } from 'zod'

const SessionId = z.string().min(1).max(200)

export const AgentStartInputSchema = z.object({
  agentId: z.string().min(1).optional(),
  cwd: z.string().min(1),
  resume: SessionId.optional(),
  agentMeta: z.record(z.string(), z.unknown()).optional(),
  mode: z.string().min(1).optional(),
  additionalDirectories: z.array(z.string().min(1)).optional(),
  tab: z
    .object({ projectId: z.string().min(1), title: z.string(), hidden: z.boolean().optional() })
    .optional(),
})

export const AgentSessionInputSchema = z.object({ sessionId: SessionId })

const PromptImages = z.array(z.object({ mimeType: z.string().min(1), data: z.string().min(1) }))

export const AgentPromptInputSchema = z.object({
  sessionId: SessionId,
  text: z.string(),
  images: PromptImages.optional(),
})

export const AgentSteerInputSchema = z.object({
  sessionId: SessionId,
  text: z.string(),
  images: PromptImages.optional(),
})

const QueuedMessageSchema = z.object({ text: z.string(), images: PromptImages.optional() })

export type QueuedMessage = z.infer<typeof QueuedMessageSchema>

export const AgentQueueInputSchema = z.object({
  sessionId: SessionId,
  messages: z.array(QueuedMessageSchema),
})

export const AgentBabysitInputSchema = z.object({ sessionId: SessionId, on: z.boolean() })

export const AgentAnswerInputSchema = z.object({
  sessionId: SessionId,
  requestId: z.string().min(1),
  optionId: z.string().min(1).nullable(),
})

export const AgentAnswerQuestionsInputSchema = z.object({
  sessionId: SessionId,
  requestId: z.string().min(1),
  content: z.record(z.string(), z.union([z.string(), z.array(z.string())])).nullable(),
})

export const AgentSetConfigInputSchema = z.object({
  sessionId: SessionId,
  configId: z.string().min(1),
  value: z.string(),
})

/** The whole list of folders beside the session's own one; it replaces the list before it. */
export const AgentSetFoldersInputSchema = z.object({
  sessionId: SessionId,
  additionalDirectories: z.array(z.string().min(1)),
})

/** Where an agent session works, and the change it still waits for. */
export interface AgentFolders {
  cwd: string
  /** The folders beside `cwd` the agent works in now. */
  additionalDirectories: string[]
  /** The list asked for last. It differs from `additionalDirectories` until the turn ends. */
  wanted: string[]
  /** True while the agent reloads its conversation with the wanted folders. */
  changing: boolean
  /** False for an agent that works in one folder only. */
  takesFolders: boolean
}

/** A preset agent and whether its binary is on the user's PATH; the answer of `agents:known`. */
export interface KnownAgentStatus {
  id: string
  label: string
  command: string
  args: string[]
  installed: boolean
}
