import { z } from 'zod'
import type { HandoffStore } from '../handoffs/handoff-store.js'
import {
  HandoffIdInputSchema,
  HandoffInputSchema,
  ListHandoffsInputSchema,
  type Handoff,
} from '../../../core-shared/src/schemas/handoff.schema.js'
import { toolMarks, type McpCaller, type McpToolDef, type ToolProvider } from './tool-types.js'

// The agent's tools for handoffs: steps it needs the operator to do outside its terminal.

/** Sent to Claude Code as the server's instructions, so the agent reaches for a handoff. */
export const HANDOFF_INSTRUCTIONS =
  "When you need the person to do anything outside this terminal (merge a PR, run a command, install something, change a setting), call create_handoff. Don't only write it in chat. Say the handoff id in chat. Each step needs the exact command, the absolute folder it runs in, what the person will see, and what to do if it differs."

const STEP_RULES =
  'Every step needs the exact command, the absolute folder it runs in, what the person will see, and what to do if it differs.'

export interface HandoffToolDeps {
  store: HandoffStore
  /** The workspace and branch of a project folder, when the app knows them. */
  placeOf: (projectDir: string) => { workspaceName: string | null; branch: string | null }
  /** Tells the operator a handoff was created. */
  announce: (handoff: Handoff) => void
}

interface ToolSpec<S extends z.ZodType> {
  name: string
  description: string
  schema: S
  readOnly?: boolean
  run: (input: z.infer<S>, caller: McpCaller) => Promise<unknown>
}

/** One tool whose input is checked against its schema before it runs. */
export function tool<S extends z.ZodType>(spec: ToolSpec<S>): McpToolDef {
  return {
    name: spec.name,
    description: spec.description,
    inputSchema: z.toJSONSchema(spec.schema, { io: 'input' }) as Record<string, unknown>,
    ...toolMarks({ destructive: false, readOnly: spec.readOnly ?? false }),
    call: async (args, caller) => {
      const parsed = spec.schema.safeParse(args)
      if (!parsed.success) throw new Error(z.prettifyError(parsed.error))
      return spec.run(parsed.data, caller)
    },
  }
}

const notFound = (id: string) => ({ error: 'not-found', message: `No handoff has the id ${id}` })

const createHandoff = ({ store, placeOf, announce }: HandoffToolDeps) =>
  tool({
    name: 'create_handoff',
    description: `Records a step the person must do outside this terminal, like merging a PR or installing something, and shows it to them. Answers its id. Never put a secret in a handoff: it is stored as plain text. ${STEP_RULES}`,
    schema: HandoffInputSchema,
    run: async (input, caller) => {
      const handoff = await store.create({
        ...input,
        claudeSessionId: caller.sessionId,
        terminalId: caller.terminalId,
        projectDir: caller.projectDir,
        ...placeOf(caller.projectDir),
      })
      announce(handoff)
      return { id: handoff.id }
    },
  })

const listHandoffs = ({ store }: HandoffToolDeps) =>
  tool({
    name: 'list_handoffs',
    description:
      "Lists this session's handoffs, open and done. Pass all to list every session's, and status to keep only open or done ones. A caller with no session, such as termctl, gets every session's.",
    schema: ListHandoffsInputSchema,
    readOnly: true,
    run: async ({ all, status }, caller) =>
      (await store.list()).filter(
        (handoff) =>
          (all || caller.sessionId === null || handoff.claudeSessionId === caller.sessionId) &&
          (status === undefined || handoff.status === status)
      ),
  })

const completeHandoff = ({ store }: HandoffToolDeps) =>
  tool({
    name: 'complete_handoff',
    description: 'Marks a handoff done, once its doneWhen check holds.',
    schema: HandoffIdInputSchema,
    run: async ({ id }) => (await store.setStatus(id, 'done', 'agent')) ?? notFound(id),
  })

const reopenHandoff = ({ store }: HandoffToolDeps) =>
  tool({
    name: 'reopen_handoff',
    description: 'Opens a done handoff again, when its step turns out not to be done.',
    schema: HandoffIdInputSchema,
    run: async ({ id }) => (await store.setStatus(id, 'open', null)) ?? notFound(id),
  })

export function handoffTools(deps: HandoffToolDeps): ToolProvider {
  const builders = [createHandoff, listHandoffs, completeHandoff, reopenHandoff]
  return { tools: () => builders.map((build) => build(deps)) }
}
