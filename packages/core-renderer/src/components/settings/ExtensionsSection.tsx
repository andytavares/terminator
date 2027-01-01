import React, { type JSX, useEffect, useState } from 'react'
import { Ellipsis, Puzzle } from 'lucide-react'
import { Button, IconButton, Menu, MenuItem } from '@terminator/extension-ui'
import type { AlertDestination } from '../../../../core-shared/src/schemas/alert-destination.schema'
import { dispatchNotification } from '../../lib/notifications'
import { recordUse } from '../../usage/record'
import {
  ActionSettingRow,
  ExtensionSettingRow,
  NotificationSettingsTable,
  partitionNotificationSettings,
  readExtensionSettings,
  type ExtensionSchema,
} from './extension-setting-rows'

type Extension = {
  id: string
  name: string
  version: string
  status: string
  errorMessage?: string
}

type SetExtensions = React.Dispatch<React.SetStateAction<Extension[]>>

/** The installed extensions, their settings schemas, and the values set for them. */
function useExtensionListing() {
  const [extensions, setExtensions] = useState<Extension[]>([])
  const [schemas, setSchemas] = useState<ExtensionSchema[]>([])
  const [values, setValues] = useState<Record<string, unknown>>({})
  // Read when the panel opens, and again whenever main says the list changed:
  // a backend can fail, or come back with its settings, while the panel is open.
  useEffect(() => {
    const readExtensions = (): void => {
      void window.electronAPI.extension.list().then((r) => setExtensions(r.extensions ?? []))
      readExtensionSettings({ setSchemas, setValues })
    }
    readExtensions()
    return window.electronAPI.extension.onListChanged(readExtensions)
  }, [])
  async function saveSetting(key: string, value: unknown): Promise<void> {
    await window.electronAPI.extension.updateSetting(key, value)
    recordUse('core.settings.change.extensions')
    setValues((prev) => ({ ...prev, [key]: value }))
  }
  return { extensions, setExtensions, schemas, values, saveSetting }
}

type Listing = ReturnType<typeof useExtensionListing>

type Notice = { title: string; message: string; key: string }

const destination: AlertDestination = { kind: 'settings', section: 'extensions' }
const notifyInfo = (n: Notice): void => dispatchNotification({ type: 'info', destination, ...n })
const notifyFailure = (n: Notice): void =>
  dispatchNotification({ type: 'error', destination, ...n })

/** Installs from a folder the operator picks, and lists it once, however the list was re-read. */
async function installExtension(setExtensions: SetExtensions): Promise<void> {
  const picked = await window.electronAPI.dialog.openDirectory()
  if ('cancelled' in picked) return
  const result = await window.electronAPI.extension.install(picked.filePath)
  if (!('extension' in result)) {
    return notifyFailure({
      title: 'Extension install failed',
      message: result.error,
      key: 'extensionInstallFailed',
    })
  }
  // The list main announced may already hold it.
  const installed = result.extension
  recordUse('core.extensions.install')
  setExtensions((prev) => [...prev.filter((e) => e.id !== installed.id), installed])
  notifyInfo({
    title: 'Extension installed',
    message: 'Reload the window to activate it.',
    key: 'extensionInstalled',
  })
}

/** Enables or disables, then reloads the window so the change takes. */
async function toggleExtension(id: string, currentStatus: string): Promise<void> {
  const result = await window.electronAPI.extension.toggle(id, currentStatus !== 'enabled')
  if (!('extension' in result)) return
  recordUse('core.extensions.toggle')
  window.location.reload()
}

const replacing = (updated: Extension) => (prev: Extension[]) =>
  prev.map((e) => (e.id === updated.id ? updated : e))

async function reloadExtension(id: string, setExtensions: SetExtensions): Promise<void> {
  const result = await window.electronAPI.extension.reload(id)
  if (!('extension' in result)) {
    return notifyFailure({
      title: 'Extension reload failed',
      message: result.error,
      key: 'extensionReloadFailed',
    })
  }
  recordUse('core.extensions.reload')
  setExtensions(replacing(result.extension))
  notifyInfo({
    title: 'Extension reloaded',
    message: 'Reload the window to see UI changes.',
    key: 'extensionReloaded',
  })
}

/** Uninstalls once the operator confirms; it cannot be undone. */
async function uninstallExtension(ext: Extension, setExtensions: SetExtensions): Promise<void> {
  if (!window.confirm(`Uninstall "${ext.name}"? This cannot be undone.`)) return
  const result = await window.electronAPI.extension.uninstall(ext.id)
  if (!('ok' in result)) {
    return notifyFailure({
      title: 'Extension uninstall failed',
      message: result.error,
      key: 'extensionUninstallFailed',
    })
  }
  recordUse('core.extensions.uninstall')
  setExtensions((prev) => prev.filter((e) => e.id !== ext.id))
  notifyInfo({
    title: 'Extension uninstalled',
    message: `"${ext.name}" uninstalled. Reload the window to remove its UI.`,
    key: 'extensionUninstalled',
  })
}

const UPGRADE_FAILED = { title: 'Extension upgrade failed', key: 'extensionUpgradeFailed' }

/** Replaces an extension with the one in a folder the operator picks: uninstall, then install. */
async function upgradeExtension(id: string, setExtensions: SetExtensions): Promise<void> {
  const picked = await window.electronAPI.dialog.openDirectory()
  if ('cancelled' in picked) return
  const removed = await window.electronAPI.extension.uninstall(id)
  if ('error' in removed) return notifyFailure({ ...UPGRADE_FAILED, message: removed.error })
  const result = await window.electronAPI.extension.install(picked.filePath)
  if (!('extension' in result)) {
    return notifyFailure({ ...UPGRADE_FAILED, message: `Failed during install: ${result.error}` })
  }
  setExtensions(replacing(result.extension))
  notifyInfo({
    title: 'Extension upgraded',
    message: 'Reload the window to activate.',
    key: 'extensionUpgraded',
  })
}

export function ExtensionsSection(): JSX.Element {
  const listing = useExtensionListing()
  const { expanded, toggleExpanded } = useExpandedSettings()

  return (
    <div className="settings-section">
      <div className="extensions-heading">
        <h3 className="settings-section__title">Extensions</h3>
        <span className="extensions-heading__count">{listing.extensions.length} installed</span>
        <Button size="sm" onClick={() => void installExtension(listing.setExtensions)}>
          Install from a folder
        </Button>
      </div>
      {listing.extensions.length === 0 && (
        <p className="settings-section__empty">No extensions installed.</p>
      )}
      {listing.extensions.map((ext) => (
        <ExtensionEntry
          key={ext.id}
          ext={ext}
          listing={listing}
          expanded={expanded.has(ext.id)}
          onToggleSettings={() => toggleExpanded(ext.id)}
        />
      ))}
    </div>
  )
}

/** Which extensions have their settings opened. */
function useExpandedSettings() {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const toggleExpanded = (id: string): void =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  return { expanded, toggleExpanded }
}

interface EntryProps {
  ext: Extension
  listing: Listing
  expanded: boolean
  onToggleSettings: () => void
}

/** One extension: its name and version, a failure's why, its switch and its menu, and its
 * settings once opened. */
function ExtensionEntry({ ext, listing, expanded, onToggleSettings }: EntryProps): JSX.Element {
  const schema = listing.schemas.find((s) => s.extensionId === ext.id)
  return (
    <div className="extension-item-wrapper">
      <div className="extension-item">
        <Puzzle className="extension-item__icon" aria-hidden="true" />
        <div className="extension-item__meta">
          <span className="extension-item__name tmui-truncate">{ext.name}</span>
          <span className="extension-item__version">{ext.version}</span>
          {ext.status === 'error' && (
            <span className="extension-item__status--error" title={ext.errorMessage}>
              Error
            </span>
          )}
        </div>
        <button
          className={`ext-toggle${ext.status === 'enabled' ? ' ext-toggle--on' : ''}`}
          role="switch"
          aria-checked={ext.status === 'enabled'}
          aria-label={`Enable ${ext.name}`}
          onClick={() => void toggleExtension(ext.id, ext.status)}
        />
        <ExtensionMenu {...{ ext, listing, expanded, onToggleSettings }} hasSettings={!!schema} />
      </div>
      {schema && expanded && (
        <SettingsList schema={schema} values={listing.values} onChange={listing.saveSetting} />
      )}
    </div>
  )
}

/** Configure when it has settings, Reload, Upgrade and Uninstall, behind one button. */
function ExtensionMenu({
  ext,
  listing,
  expanded,
  onToggleSettings,
  hasSettings,
}: EntryProps & { hasSettings: boolean }): JSX.Element {
  const [open, setOpen] = useState(false)
  const label = `Actions for ${ext.name}`
  return (
    <span className="extension-item__menu">
      <IconButton icon={Ellipsis} size="sm" label={label} onClick={() => setOpen((v) => !v)} />
      {open && (
        <Menu label={label} align="end" onDismiss={() => setOpen(false)}>
          <ExtensionMenuItems
            {...{ ext, listing, expanded, onToggleSettings, hasSettings }}
            onChosen={() => setOpen(false)}
          />
        </Menu>
      )}
    </span>
  )
}

/** Each item closes the menu, then runs. */
function ExtensionMenuItems(
  props: EntryProps & { hasSettings: boolean; onChosen: () => void }
): JSX.Element {
  const { ext, expanded, onToggleSettings, hasSettings, onChosen } = props
  const { setExtensions } = props.listing
  const choose = (run: () => unknown) => () => {
    onChosen()
    void run()
  }
  return (
    <>
      {hasSettings && (
        <MenuItem onSelect={choose(onToggleSettings)}>
          {expanded ? 'Hide settings' : 'Configure'}
        </MenuItem>
      )}
      <MenuItem onSelect={choose(() => reloadExtension(ext.id, setExtensions))}>Reload</MenuItem>
      <MenuItem onSelect={choose(() => upgradeExtension(ext.id, setExtensions))}>Upgrade</MenuItem>
      <MenuItem danger onSelect={choose(() => uninstallExtension(ext, setExtensions))}>
        Uninstall
      </MenuItem>
    </>
  )
}

interface SettingsListProps {
  schema: ExtensionSchema
  values: Record<string, unknown>
  onChange: (key: string, value: unknown) => Promise<void>
}

/** The schema's description, a row per setting or action, then its notifications table. */
function SettingsList({ schema, values, onChange }: SettingsListProps): JSX.Element {
  const { rows, rest } = partitionNotificationSettings(schema.properties)
  return (
    <div className="extension-settings-panel">
      {schema.description && <p className="extension-settings-panel__desc">{schema.description}</p>}
      {rest.map(([key, def]) =>
        def.type === 'action' && def.channel ? (
          <ActionSettingRow key={key} def={def} />
        ) : (
          <ExtensionSettingRow
            key={key}
            propKey={key}
            def={def}
            value={values[key] ?? def.default}
            onChange={onChange}
          />
        )
      )}
      {rows.length > 0 && (
        <NotificationSettingsTable rows={rows} values={values} onChange={onChange} />
      )}
    </div>
  )
}
