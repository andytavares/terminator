import type React from 'react'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Puzzle } from 'lucide-react'
import { useExtensionRegistry, type GlobalTabRegistration } from '../../extensions/registry'
import { useSettingsPanel } from '../../stores/settings-panel.store'
import './Deck.css'

const HOME_TAB_ID = 'core.home'

/** Core's places first, then the extensions' (the loader gives theirs sortOrder 1), unless a
 * registration asked for a place of its own. */
const placeWeight = (tab: GlobalTabRegistration): number =>
  tab.sortOrder !== undefined ? tab.sortOrder : tab.id.startsWith('core.') ? 0 : 1

/** The app's places, each with its label (ADR 161, 175); choosing the one shown leaves it. */
export function DeckPlaces(): React.JSX.Element {
  const { globalTabs, activeGlobalTabId } = useExtensionRegistry(
    useShallow((s) => ({ globalTabs: s.globalTabs, activeGlobalTabId: s.activeGlobalTabId }))
  )
  const places = useMemo(
    () =>
      Array.from(globalTabs.values())
        .filter((tab) => !tab.hidden)
        .sort((a, b) => placeWeight(a) - placeWeight(b)),
    [globalTabs]
  )
  const settingsOpen = useSettingsPanel((s) => s.section !== null)
  const shownId = settingsOpen ? null : activeGlobalTabId
  const select = (id: string) => {
    useSettingsPanel.getState().close()
    useExtensionRegistry.getState().setActiveGlobalTab(id === shownId ? null : id)
  }
  return (
    <nav className="deck-places" aria-label="Places">
      {places.map((tab) => (
        <Place key={tab.id} tab={tab} current={tab.id === shownId} onSelect={select} />
      ))}
    </nav>
  )
}

interface PlaceProps {
  tab: GlobalTabRegistration
  current: boolean
  onSelect: (id: string) => void
}

/** The full name for a reader: the label, with what a badge counts. */
function accessibleName(tab: GlobalTabRegistration): string {
  if ((tab.badge ?? 0) > 0 && tab.badgeLabel) return `${tab.label}, ${tab.badgeLabel}`
  return tab.label
}

function Place({ tab, current, onSelect }: PlaceProps): React.JSX.Element {
  const badge = tab.badge ?? 0
  const badgeClass = `deck-place__count${tab.id === HOME_TAB_ID ? ' deck-place__count--ask' : ''}`
  return (
    <button
      type="button"
      className={`deck-place${current ? ' deck-place--current' : ''}`}
      aria-current={current ? 'page' : undefined}
      aria-label={accessibleName(tab)}
      onClick={() => onSelect(tab.id)}
    >
      {/* Puzzle reads as "an extension" for a place that names no icon. */}
      <span className="deck-place__icon" aria-hidden="true">
        {tab.icon ?? <Puzzle />}
      </span>
      <span className="deck-place__label">{tab.caption ?? tab.label}</span>
      {badge > 0 && <span className={badgeClass}>{badge > 99 ? '99+' : badge}</span>}
    </button>
  )
}
