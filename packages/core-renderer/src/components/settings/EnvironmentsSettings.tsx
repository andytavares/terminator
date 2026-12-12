import React, { useEffect, useState } from 'react'
import { Button, Checkbox } from '@terminator/extension-ui'
import { useSettingsStore } from '../../stores/settings.store'
import { useSettingsPanel } from '../../stores/settings-panel.store'
import { useExtensionRegistry } from '../../extensions/registry'
import { StopEnvironmentButton } from '../environments/StopEnvironmentButton'
import { useEnvironmentRows } from '../environments/EnvironmentsScreen'
import type { EnvironmentRow } from '../environments/environment-rows'
import { parsePatterns } from './patterns'
import type { EnvironmentsSettings as Value } from '../../../../core-shared/src/schemas/environment.schema'
import './SettingsPanel.css'

/** Why environments cannot run here, in words from main; null when they can or are turned off. */
function useUnavailableReason(enabled: boolean): string | null {
  const [reason, setReason] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void window.electronAPI.environments
      .availability()
      .then((result) => {
        if (!cancelled && 'data' in result) setReason(result.data.ok ? null : result.data.reason)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [enabled])
  return enabled ? reason : null
}

export function EnvironmentsSettings(): React.JSX.Element | null {
  const settings = useSettingsStore((s) => s.globalSettings?.environments)
  const update = useSettingsStore((s) => s.updateEnvironments)
  const reason = useUnavailableReason(settings?.enabled ?? false)
  if (!settings) return null
  const save = (patch: Partial<Value>): void => void update(patch)
  return (
    <div className="settings-section">
      <h3 className="settings-section__title">Environments</h3>
      <p className="settings-section__hint">
        A Linux VM per worktree runs your code, its services and its checks.
      </p>
      <EnabledField enabled={settings.enabled} onSave={save} />
      {reason && (
        <p role="status" className="settings-section__hint">
          {reason}
        </p>
      )}
      <EnvironmentFields settings={settings} save={save} />
      <RunningEnvironments />
    </div>
  )
}

/** Every environment that holds a place under Max running, each with a way to stop it. */
function RunningEnvironments(): React.JSX.Element {
  const rows = useEnvironmentRows(false)
  return (
    <>
      <h4 className="settings-section__label">Running environments</h4>
      {rows.length === 0 && <p className="settings-section__empty">No environment is running.</p>}
      <ul aria-label="Running environments" className="qa-settings-list">
        {rows.map((row) => (
          <RunningEnvironment key={row.worktree} row={row} />
        ))}
      </ul>
      <Button variant="ghost" onClick={openEnvironmentsScreen}>
        Open Environments
      </Button>
    </>
  )
}

function openEnvironmentsScreen(): void {
  useSettingsPanel.getState().close()
  useExtensionRegistry.getState().setActiveGlobalTab('core.environments')
}

function RunningEnvironment({ row }: { row: EnvironmentRow }): React.JSX.Element {
  const count = row.sessions.length
  const parts = [
    row.branch,
    row.workspaceName,
    row.state,
    `${count} ${count === 1 ? 'session' : 'sessions'}`,
  ]
  return (
    <li className="qa-settings-list__row">
      <span className="qa-settings-list__label" title={row.worktree}>
        {parts.filter((part) => part !== null).join(' · ')}
      </span>
      <StopEnvironmentButton worktree={row.worktree} />
    </li>
  )
}

interface FieldsProps {
  settings: Value
  save: (patch: Partial<Value>) => void
}

function EnvironmentFields({ settings, save }: FieldsProps): React.JSX.Element {
  return (
    <>
      <NumberField
        label="Max running"
        field="maxRunning"
        range={[1, 16]}
        settings={settings}
        save={save}
      />
      <NumberField label="CPUs" field="cpus" range={[1, 16]} settings={settings} save={save} />
      <NumberField
        label="Memory (GB)"
        field="memoryGb"
        range={[1, 64]}
        settings={settings}
        save={save}
      />
      <AllowlistField
        label="Allowed hosts"
        hosts={settings.allowlist}
        onSave={(allowlist) => save({ allowlist })}
      />
    </>
  )
}

function EnabledField(props: {
  enabled: boolean
  onSave: (patch: Partial<Value>) => void
}): React.JSX.Element {
  return (
    <div className="settings-section__field">
      <label className="settings-section__label settings-section__label--inline">
        <Checkbox
          checked={props.enabled}
          label="Turn on environments"
          onChange={(enabled) => props.onSave({ enabled })}
        />
        Turn on environments
      </label>
    </div>
  )
}

interface NumberFieldProps {
  label: string
  field: 'maxRunning' | 'cpus' | 'memoryGb'
  range: [number, number]
  settings: Value
  save: (patch: Partial<Value>) => void
}

/** A whole number in its range, saved when the box loses focus. */
function NumberField({ label, field, range, settings, save }: NumberFieldProps) {
  const [min, max] = range
  return (
    <div className="settings-section__field">
      <label className="settings-section__label">{label}</label>
      <input
        type="number"
        aria-label={label}
        className="settings-section__input"
        min={min}
        max={max}
        key={settings[field]}
        defaultValue={settings[field]}
        onBlur={(e) => {
          const value = Number(e.target.value)
          const valid = Number.isInteger(value) && value >= min && value <= max
          if (valid && value !== settings[field]) save({ [field]: value })
        }}
      />
    </div>
  )
}

interface AllowlistFieldProps {
  label: string
  hosts: string[]
  onSave: (hosts: string[]) => void
}

/** One host per line, saved when the box loses focus. */
export function AllowlistField({ label, hosts, onSave }: AllowlistFieldProps): React.JSX.Element {
  const text = hosts.join('\n')
  return (
    <div className="settings-section__field">
      <label className="settings-section__label">{label}</label>
      <textarea
        aria-label={label}
        className="settings-section__input settings-section__textarea"
        key={text}
        defaultValue={text}
        rows={5}
        onBlur={(e) => onSave(parsePatterns(e.target.value))}
      />
      <span className="settings-section__hint">One host per line. * matches any subdomain.</span>
    </div>
  )
}
