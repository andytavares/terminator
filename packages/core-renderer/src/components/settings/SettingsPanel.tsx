import React, { useEffect, useState } from 'react'
import { ModalShell } from '@terminator/extension-ui'
import { GlobalSettings, type GlobalPage } from './GlobalSettings'
import { SettingsSearchField, SettingsSearchResults } from './SettingsSearch'
import { IntegrationsSettings } from './IntegrationsSettings'
import { WorkspaceSettings } from './WorkspaceSettings'
import { ExtensionsSection } from './ExtensionsSection'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { recordUse } from '../../usage/record'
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
  const [section, setSection] = useState<Section>(
    initialSection === 'workspace' && !activeWorkspaceId ? 'global' : initialSection
  )
  const [query, setQuery] = useState('')
  useRecordShown(section)

  return (
    <ModalShell label="Settings" className="settings-panel" onDismiss={onClose}>
      <div className="settings-panel__sidebar">
        <h2 className="settings-panel__title">Settings</h2>
        <SettingsSearchField query={query} onChange={setQuery} />
        <SettingsNav section={section} onSelect={setSection} hasWorkspace={!!activeWorkspaceId} />
      </div>
      <div className="settings-panel__content">
        <button className="settings-panel__close" onClick={onClose}>
          ✕
        </button>
        <SectionContent section={section} workspaceId={activeWorkspaceId} query={query} />
      </div>
    </ModalShell>
  )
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
const SECTIONS: Array<{ section: Section; label: string; page?: GlobalPage }> = [
  { section: 'global', label: 'Appearance', page: 'appearance' },
  { section: 'terminal', label: 'Terminal', page: 'terminal' },
  { section: 'interface', label: 'Interface', page: 'interface' },
  { section: 'workspace', label: 'This workspace' },
  { section: 'integrations', label: 'Integrations' },
  { section: 'extensions', label: 'Extensions' },
]

const GLOBAL_PAGES = SECTIONS.flatMap(({ label, page }) => (page ? [{ label, page }] : []))

interface NavProps {
  section: Section
  onSelect: (section: Section) => void
  /** This workspace is offered only while a workspace is active. */
  hasWorkspace: boolean
}

function SettingsNav({ section, onSelect, hasWorkspace }: NavProps): React.JSX.Element {
  const offered = SECTIONS.filter((s) => s.section !== 'workspace' || hasWorkspace)
  return (
    <nav className="settings-panel__nav">
      {offered.map(({ section: value, label }) => (
        <button
          key={value}
          className={`settings-panel__nav-item${section === value ? ' settings-panel__nav-item--active' : ''}`}
          onClick={() => onSelect(value)}
        >
          {label}
        </button>
      ))}
    </nav>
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
