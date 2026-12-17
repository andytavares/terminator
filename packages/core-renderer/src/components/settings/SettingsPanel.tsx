import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Blocks,
  Folder,
  Palette,
  PanelsTopLeft,
  Plug,
  SquareTerminal,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { GlobalSettings, type GlobalPage } from './GlobalSettings'
import { SettingsSearchField, SettingsSearchResults } from './SettingsSearch'
import { IntegrationsSettings } from './IntegrationsSettings'
import { WorkspaceSettings } from './WorkspaceSettings'
import { ExtensionsSection } from './ExtensionsSection'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { recordUse } from '../../usage/record'
import { AskDockHost } from '../../shell/AskDockHost'
import type { SettingsSection as Section } from '../../stores/settings-panel.store'
import '@terminator/extension-ui/settings-fields.css'
import './SettingsPanel.css'

interface Props {
  onClose: () => void
  /** The page to open on. This workspace falls back to the first page with no workspace. */
  initialSection?: Section
  /** The workspace This workspace shows. Without it, the active workspace. */
  workspaceId?: string | null
}

export function SettingsPanel({
  onClose,
  initialSection = 'global',
  workspaceId,
}: Props): React.JSX.Element {
  const activeWorkspaceId = useShownWorkspaceId(workspaceId)
  const [section, setSection] = useOpenSection(initialSection, activeWorkspaceId)
  const [query, setQuery] = useState('')
  useRecordShown(section)
  useCloseOnEscapeOutsideOverlays(onClose)
  const navRef = useFocusOpenPage()

  return (
    <section className="settings-panel" aria-label="Settings">
      <SettingsHeader query={query} onQuery={setQuery} onClose={onClose} />
      <div className="settings-panel__body">
        <SettingsNav
          navRef={navRef}
          section={section}
          onSelect={setSection}
          hasWorkspace={!!activeWorkspaceId}
        />
        <div className="settings-panel__content">
          <SectionContent section={section} workspaceId={activeWorkspaceId} query={query} />
        </div>
      </div>
      <AskDockHost overSettings />
    </section>
  )
}

interface HeaderProps {
  query: string
  onQuery: (query: string) => void
  onClose: () => void
}

/** As tall as the stage's top bar: back out of Settings, its title, and the search. */
function SettingsHeader({ query, onQuery, onClose }: HeaderProps): React.JSX.Element {
  return (
    <header className="settings-panel__header">
      <button className="settings-panel__close" aria-label="Close settings" onClick={onClose}>
        <ArrowLeft aria-hidden="true" />
      </button>
      <h2 className="settings-panel__title">Settings</h2>
      <SettingsSearchField query={query} onChange={onQuery} />
    </header>
  )
}

/** This workspace falls back to the first page when no workspace is shown. */
function useOpenSection(
  initialSection: Section,
  workspaceId: string | null
): [Section, (section: Section) => void] {
  return useState<Section>(
    initialSection === 'workspace' && !workspaceId ? 'global' : initialSection
  )
}

/** Escape closes the page, unless something drawn over it (a dialog, a menu) took the key.
 * Unlike hooks/useCloseOnEscape, which closes on any Escape: a page has overlays of its own. */
function useCloseOnEscapeOutsideOverlays(onClose: () => void): void {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if ((event.target as Element | null)?.closest?.('dialog, [popover]')) return
      onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])
}

/** Takes focus from the terminal onto the open page's nav item, so the keys typed next land here. */
function useFocusOpenPage(): React.RefObject<HTMLElement | null> {
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus()
  }, [])
  return navRef
}

/** Counts each page as it is shown. */
function useRecordShown(section: Section): void {
  useEffect(() => {
    const label = SECTIONS.find((s) => s.section === section)?.label ?? section
    recordUse(`core.settings.${section}`, 'shown', {
      declare: { label: `Settings: ${label}`, kind: 'control', source: 'core' },
    })
  }, [section])
}

/** The workspace This workspace shows: the one asked for, else the active one. */
function useShownWorkspaceId(asked: string | null | undefined): string | null {
  const activeId = useWorkspaceStore((s) => s.activeWorkspaceId)
  return asked ?? activeId
}

/** The nav's pages; a global settings page names the part of `GlobalSettings` it shows. */
const SECTIONS: Array<{ section: Section; label: string; icon: LucideIcon; page?: GlobalPage }> = [
  { section: 'global', label: 'Appearance', icon: Palette, page: 'appearance' },
  { section: 'terminal', label: 'Terminal', icon: SquareTerminal, page: 'terminal' },
  { section: 'interface', label: 'Interface', icon: PanelsTopLeft, page: 'interface' },
  { section: 'workspace', label: 'This workspace', icon: Folder },
  { section: 'integrations', label: 'Integrations', icon: Plug },
  { section: 'extensions', label: 'Extensions', icon: Blocks },
]

const GLOBAL_PAGES = SECTIONS.flatMap(({ label, page }) => (page ? [{ label, page }] : []))

interface NavProps {
  navRef: React.RefObject<HTMLElement | null>
  section: Section
  onSelect: (section: Section) => void
  /** This workspace is offered only while a workspace is active. */
  hasWorkspace: boolean
}

function SettingsNav({ navRef, section, onSelect, hasWorkspace }: NavProps): React.JSX.Element {
  const offered = SECTIONS.filter((s) => s.section !== 'workspace' || hasWorkspace)
  return (
    <div className="settings-panel__sidebar">
      <nav ref={navRef} className="settings-panel__nav" aria-label="Settings pages">
        {offered.map(({ section: value, label, icon: Icon }) => (
          <button
            key={value}
            className={`settings-panel__nav-item${section === value ? ' settings-panel__nav-item--active' : ''}`}
            aria-current={section === value ? 'page' : undefined}
            onClick={() => onSelect(value)}
          >
            <Icon aria-hidden="true" />
            <span className="settings-panel__nav-label">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

/** The open page, or with a query the fields that match it. */
function SectionContent({
  section,
  workspaceId,
  query,
}: {
  section: Section
  workspaceId: string | null
  query: string
}) {
  if (query.trim()) return <SettingsSearchResults query={query} pages={GLOBAL_PAGES} />
  const page = SECTIONS.find((s) => s.section === section)?.page
  if (page) return <GlobalSettings page={page} />
  switch (section) {
    case 'workspace':
      return workspaceId ? <WorkspaceSettings workspaceId={workspaceId} /> : null
    case 'integrations':
      return <IntegrationsSettings />
    case 'extensions':
      return <ExtensionsSection />
    default:
      return null
  }
}
