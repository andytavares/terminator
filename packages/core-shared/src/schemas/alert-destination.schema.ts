import { z } from 'zod'

/** Where clicking one of core's own alerts leads. An extension's alert carries its own handler. */
export const AlertDestinationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('session'), sessionId: z.string().min(1) }),
  z.object({
    kind: z.literal('settings'),
    section: z.enum(['global', 'terminal', 'interface', 'workspace', 'integrations', 'extensions']),
  }),
  /** The environment of `worktree`. */
  z.object({ kind: z.literal('environment'), worktree: z.string().min(1) }),
  z.object({ kind: z.literal('home') }),
  z.object({ kind: z.literal('extension'), extensionId: z.string().min(1) }),
])

export type AlertDestination = z.infer<typeof AlertDestinationSchema>
