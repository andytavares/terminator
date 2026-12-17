import React from 'react'
import { CalendarDays, Inbox, FolderOpen, Layers, Archive, Plus, Settings } from 'lucide-react'
import { Button, IconButton, Kbd } from '@terminator/extension-ui'
import { useTopBarTabs } from '@terminator/extension-sdk/renderer'
import { useVaultStore, type VaultView } from '../stores/vault.store'
import { localDate } from '../utils/local-date'

const NAV_ITEMS: Array<{ view: VaultView; label: string; icon: React.ReactNode }> = [
  { view: 'daily', label: 'Today', icon: <CalendarDays className="tm-icon" /> },
  { view: 'inbox', label: 'Inbox', icon: <Inbox className="tm-icon" /> },
  { view: 'projects', label: 'Projects', icon: <FolderOpen className="tm-icon" /> },
  { view: 'areas', label: 'Areas', icon: <Layers className="tm-icon" /> },
  { view: 'archive', label: 'Archive', icon: <Archive className="tm-icon" /> },
]

const FINISHED = new Set(['done', 'migrated', 'cancelled'])

/** The count each item shows: open tasks on today's page, items in the inbox. The day store
 *  holds whichever day is on screen, so Today counts only while today is shown. */
function useCounts(): Partial<Record<VaultView, number>> {
  const { todayLog, viewingDate, inboxCount } = useVaultStore()
  const showingToday = viewingDate === null || viewingDate === localDate(new Date())
  const openToday = (todayLog?.tasks ?? []).filter((t) => !FINISHED.has(t.status)).length
  return { daily: showingToday ? openToday : 0, inbox: inboxCount }
}

/** The vault's sections, in the app's top bar when it shows them, else as one row above the page. */
export function VaultNav({ onDataTools }: { onDataTools: () => void }): React.JSX.Element {
  const { activeView, setView } = useVaultStore()
  const counts = useCounts()
  const inTopBar = useTopBarTabs({
    label: 'Vault sections',
    tabs: NAV_ITEMS.map(({ view, label }) => ({
      id: view,
      label,
      count: counts[view] || undefined,
    })),
    current: activeView,
    onSelect: (view) => setView(view as VaultView),
  })
  return (
    <nav className="vault-nav" aria-label="Vault">
      {!inTopBar && <SectionButtons counts={counts} />}
      <span className="vault-nav__spacer" />
      <IconButton icon={Settings} label="Data tools" onClick={onDataTools} />
      <CaptureButton primary={activeView === 'daily'} />
    </nav>
  )
}

function SectionButtons({ counts }: { counts: Partial<Record<VaultView, number>> }) {
  const { activeView, setView } = useVaultStore()
  return (
    <>
      <div className="vault-nav__heading">Vault</div>
      {NAV_ITEMS.map(({ view, label, icon }) => (
        <button
          key={view}
          data-view={view}
          className={`vault-nav__item${activeView === view ? ' vault-nav__item--active' : ''}`}
          onClick={() => setView(view)}
        >
          <span className="vault-nav__item-icon">{icon}</span>
          <span className="vault-nav__item-label">{label}</span>
          {(counts[view] ?? 0) > 0 && <span className="vault-nav__badge">{counts[view]}</span>}
        </button>
      ))}
    </>
  )
}

/** The ink primary on Today only: the other sections each have their own main action. */
function CaptureButton({ primary }: { primary: boolean }): React.JSX.Element {
  const { setShowCaptureModal } = useVaultStore()
  return (
    <Button
      variant={primary ? 'primary' : 'secondary'}
      className="vault-nav__capture"
      onClick={() => setShowCaptureModal(true)}
    >
      <Plus className="tm-icon" aria-hidden="true" />
      <span>Capture</span>
      <Kbd>⌘⇧O</Kbd>
    </Button>
  )
}
