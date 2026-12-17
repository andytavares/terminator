import { useMemo } from 'react'
import { workHits, type SearchHit, type WorkToSearch } from '../components/home/desk-search'
import { useDeskSelection } from '../components/home/desk-selection'
import { useMyTickets } from '../components/home/start-work-model'
import { useStartWorkStore } from '../components/home/start-work'
import { useWorkThreads } from '../components/home/useWorkThreads'
import { useExtensionRegistry } from '../extensions/registry'
import type { QuickAction } from './types'

/** Opens the task on Home, or starts work on the ticket. */
function openHit(hit: SearchHit): void {
  if (hit.kind === 'thread') {
    useExtensionRegistry.getState().setActiveGlobalTab('core.home')
    useDeskSelection.getState().openThread(hit.key)
  }
  if (hit.kind === 'ticket') useStartWorkStore.getState().openLauncher(hit.issue.key)
}

const hitId = (hit: SearchHit): string =>
  hit.kind === 'thread' ? `work:thread:${hit.key}` : `work:ticket:${hit.issue.key}`

/** One action per task, and per ticket no task has yet. The palette lists no 'work' group, so
 * they show only when the typed text matches them. */
export function buildWorkActions(work: WorkToSearch): QuickAction[] {
  return workHits(work).map((hit) => ({
    id: hitId(hit),
    label: hit.label,
    group: 'work',
    description: hit.detail,
    run: () => openHit(hit),
  }))
}

/** The work actions for the tasks and tickets the operator has now. */
export function useWorkActions(): QuickAction[] {
  const { threads } = useWorkThreads()
  const tickets = useMyTickets()
  return useMemo(() => buildWorkActions({ threads, tickets }), [threads, tickets])
}
