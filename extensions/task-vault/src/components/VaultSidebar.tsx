import React from 'react'
import { CalendarDays, Inbox, FolderOpen, Layers, Archive, Plus } from 'lucide-react'
import { Kbd } from '@terminator/extension-ui'
import { useVaultStore, type VaultView } from '../stores/vault.store'

const NAV_ITEMS: Array<{ view: VaultView; label: string; icon: React.ReactNode }> = [
  { view: 'daily', label: 'Today', icon: <CalendarDays className="tm-icon" /> },
  { view: 'inbox', label: 'Inbox', icon: <Inbox className="tm-icon" /> },
  { view: 'projects', label: 'Projects', icon: <FolderOpen className="tm-icon" /> },
  { view: 'areas', label: 'Areas', icon: <Layers className="tm-icon" /> },
  { view: 'archive', label: 'Archive', icon: <Archive className="tm-icon" /> },
]

const FINISHED = new Set(['done', 'migrated', 'cancelled'])

/** The count each item shows: open tasks on today's page, items in the inbox. */
function useCounts(): Partial<Record<VaultView, number>> {
  const { todayLog, inboxCount } = useVaultStore()
  const openToday = (todayLog?.tasks ?? []).filter((t) => !FINISHED.has(t.status)).length
  return { daily: openToday, inbox: inboxCount }
}

export function VaultSidebar(): React.JSX.Element {
  const { activeView, setView, setShowCaptureModal } = useVaultStore()
  const counts = useCounts()
  return (
    <nav className="vault-sidebar" aria-label="Task Vault">
      <div className="vault-sidebar__heading">Task Vault</div>
      {NAV_ITEMS.map(({ view, label, icon }) => (
        <button
          key={view}
          data-view={view}
          className={`vault-sidebar__item${activeView === view ? ' vault-sidebar__item--active' : ''}`}
          onClick={() => setView(view)}
        >
          <span className="vault-sidebar__item-icon">{icon}</span>
          <span className="vault-sidebar__item-label">{label}</span>
          {(counts[view] ?? 0) > 0 && <span className="vault-sidebar__badge">{counts[view]}</span>}
        </button>
      ))}
      <button className="vault-sidebar__capture" onClick={() => setShowCaptureModal(true)}>
        <Plus className="tm-icon" aria-hidden="true" />
        <span>Capture</span>
        <Kbd>⌘⇧O</Kbd>
      </button>
    </nav>
  )
}
