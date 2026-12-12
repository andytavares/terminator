import type { BrowserWindow } from 'electron'
import type { z } from 'zod'
import { defineChannel, validationError, type ChannelSpec } from '@terminator/extension-sdk'
import { registerInvokeTable, noPayload } from './invoke-table.js'
import { sendToWindow } from '../safe-send.js'
import type { HandoffStore } from '../handoffs/handoff-store.js'
import {
  HandoffIdInputSchema,
  type Handoff,
} from '../../../core-shared/src/schemas/handoff.schema.js'

// Core-only. Handoffs: steps agents need the operator to do outside their terminal.

const failed = (error: unknown) => ({
  error: 'failed',
  message: error instanceof Error ? error.message : String(error),
})

/** One row: the payload schema, and what to send back inside `{ data }`. */
function row<S extends z.ZodType>(
  channel: string,
  schema: S,
  answer: (input: z.infer<S>) => unknown
): ChannelSpec {
  return defineChannel({
    channel,
    schema,
    invalid: validationError,
    run: async (input) => ({ data: await answer(input) }),
    onError: failed,
  })
}

export interface HandoffHandlerDeps {
  store: HandoffStore
  getWindow: () => BrowserWindow | null
}

const found = (id: string, handoff: Handoff | null): Handoff => {
  if (handoff === null) throw new Error(`No handoff has the id ${id}`)
  return handoff
}

export function registerHandoffHandlers({ store, getWindow }: HandoffHandlerDeps): void {
  registerInvokeTable([
    row('handoffs:list', noPayload, () => store.list()),
    row('handoffs:complete', HandoffIdInputSchema, async ({ id }) =>
      found(id, await store.setStatus(id, 'done', 'operator'))
    ),
    row('handoffs:reopen', HandoffIdInputSchema, async ({ id }) =>
      found(id, await store.setStatus(id, 'open', null))
    ),
  ])
  store.onChanged((handoffs) => sendToWindow(getWindow(), 'handoffs:changed', handoffs))
}
