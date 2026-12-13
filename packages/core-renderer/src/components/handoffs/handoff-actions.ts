import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import { useHandoffsStore } from '../../stores/handoffs.store'
import { useToastStore } from '../../stores/toast.store'
import { useExtensionRegistry } from '../../extensions/registry'
import { firstUntickedStep } from './handoff-order'

// What the operator does to a handoff from the screen, Home and the session's bar.

/** Marks the handoff done and says so, with an Undo that reopens it. */
export function markHandoffDone(handoff: Handoff): void {
  const { complete, reopen } = useHandoffsStore.getState()
  void complete(handoff.id)
  useToastStore.getState().addToast({
    type: 'success',
    message: `Marked done: ${handoff.title}`,
    action: { label: 'Undo', onSelect: () => void reopen(handoff.id) },
  })
}

export function copyCommand(command: string): void {
  navigator.clipboard.writeText(command).catch(() => undefined)
}

/** Copies the command of the first step not yet ticked; nothing when that step has none. */
export function copyNextCommand(handoff: Handoff): void {
  const command = firstUntickedStep(handoff)?.command
  if (command !== undefined) copyCommand(command)
}

/** Opens the handoff on the Handoffs screen. */
export function openOnHandoffsScreen(handoff: Handoff): void {
  useHandoffsStore.getState().focus(handoff.id)
  useExtensionRegistry.getState().setActiveGlobalTab('core.handoffs')
}
