import { z } from 'zod'

// A handoff: a step an agent needs the operator to do outside its terminal, with full steps.
// It stays until the operator, or the agent, marks it done.

const Text = z.string().trim().min(1)

const PlaceSchema = z.object({
  kind: z.enum(['mac-terminal', 'environment', 'browser', 'app', 'other']),
  folder: Text.optional(),
  url: Text.optional(),
})

const StepSchema = z.object({
  action: Text,
  where: PlaceSchema,
  command: Text.optional(),
  expect: Text,
  ifNot: Text,
})

type Step = z.infer<typeof StepSchema>

/** What the step lacks for the person to do it, as [field, message], or null. */
function missingPlace(step: Step): [field: string, message: string] | null {
  const { kind, folder, url } = step.where
  const commandHere =
    kind === 'mac-terminal' || (step.command !== undefined && kind !== 'environment')
  if (commandHere && !folder?.startsWith('/')) {
    return ['folder', 'give the absolute folder the command runs in']
  }
  if (kind === 'browser' && url === undefined) return ['url', 'give the address to open']
  return null
}

/** What an agent sends to create a handoff. */
export const HandoffInputSchema = z
  .object({
    title: Text,
    why: Text,
    steps: z.array(StepSchema).min(1),
    doneWhen: Text,
    /** Ids of handoffs to finish first. */
    after: z.array(Text).optional(),
  })
  .superRefine(({ steps }, context) => {
    steps.forEach((step, index) => {
      const missing = missingPlace(step)
      if (missing === null) return
      const [field, message] = missing
      context.addIssue({
        code: 'custom',
        path: ['steps', index, 'where', field],
        message: `steps[${index}].where.${field}: ${message}`,
      })
    })
  })
type HandoffInput = z.infer<typeof HandoffInputSchema>

type HandoffStatus = 'open' | 'done'

/** A handoff as stored: what the agent sent, who sent it from where, which steps are ticked, and whether it is done. */
export interface Handoff extends HandoffInput {
  id: string
  claudeSessionId: string | null
  terminalId: string | null
  projectDir: string
  workspaceName: string | null
  branch: string | null
  createdAt: string
  status: HandoffStatus
  doneAt: string | null
  doneBy: 'operator' | 'agent' | null
  /** Indexes of the steps the operator has ticked, sorted. Ticks never complete the handoff. */
  ticked: number[]
}

export const HandoffIdInputSchema = z.object({ id: Text })

export const HandoffTickInputSchema = z.object({
  id: Text,
  step: z.number().int().min(0),
  ticked: z.boolean(),
})

export const ListHandoffsInputSchema = z.object({
  /** Every session's handoffs, not only the caller's. */
  all: z.boolean().default(false),
  status: z.enum(['open', 'done']).optional(),
})
