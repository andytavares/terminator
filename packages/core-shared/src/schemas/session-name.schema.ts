import { z } from 'zod'

/** The text to name a session from: its first prompt. Longer than a hook report keeps, so a typed one fits. */
export const SessionNameInputSchema = z.object({ text: z.string().max(100_000) })
