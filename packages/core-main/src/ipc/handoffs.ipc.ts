import type { BrowserWindow } from 'electron'
import { registerInvokeTable, noPayload, dataRow } from './invoke-table.js'
import { sendToWindow } from '../safe-send.js'
import type { HandoffStore } from '../handoffs/handoff-store.js'
import {
  HandoffIdInputSchema,
  HandoffTickInputSchema,
  type Handoff,
} from '../../../core-shared/src/schemas/handoff.schema.js'

// Core-only. Handoffs: steps agents need the operator to do outside their terminal.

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
    dataRow('handoffs:list', noPayload, () => store.list()),
    dataRow('handoffs:complete', HandoffIdInputSchema, async ({ id }) =>
      found(id, await store.setStatus(id, 'done', 'operator'))
    ),
    dataRow('handoffs:reopen', HandoffIdInputSchema, async ({ id }) =>
      found(id, await store.setStatus(id, 'open', null))
    ),
    dataRow('handoffs:tick', HandoffTickInputSchema, async ({ id, step, ticked }) =>
      found(id, await store.setTicked(id, step, ticked))
    ),
  ])
  store.onChanged((handoffs) => sendToWindow(getWindow(), 'handoffs:changed', handoffs))
}
