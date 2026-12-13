import React, { useEffect, useState } from 'react'
import { Button, Checkbox } from '@terminator/extension-ui'
import { useSettingsStore } from '../../stores/settings.store'
import { useSettingsPanel } from '../../stores/settings-panel.store'
import { useExtensionRegistry } from '../../extensions/registry'
import { useEnvironmentsStore } from '../../stores/environments.store'
import { parsePatterns } from './patterns'
import {
  isRunningEnvironment,
  type EnvironmentsSettings as Value,
} from '../../../../core-shared/src/schemas/environment.schema'
import './SettingsPanel.css'
import './EnvironmentsSettings.css'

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

/** How many environments run and failed, with the way to the screen that manages them. */
function RunningEnvironments(): React.JSX.Element {
  const environments = useEnvironmentsStore((s) => s.environments)
  const running = environments.filter(isRunningEnvironment).length
  const failed = environments.filter((e) => e.state === 'failed').length
  return (
    <div className="environments-settings__summary">
      <span className="environments-settings__summary-text">
        <b>{`${running} running`}</b>
        {failed > 0 && <span className="settings-section__hint">{`and ${failed} failed`}</span>}
      </span>
      <Button onClick={openEnvironmentsScreen}>Open Environments</Button>
    </div>
  )
}

function openEnvironmentsScreen(): void {
  useSettingsPanel.getState().close()
  useExtensionRegistry.getState().setActiveGlobalTab('core.environments')
}

interface FieldsProps {
  settings: Value
  save: (patch: Partial<Value>) => void
}

function EnvironmentFields({ settings, save }: FieldsProps): React.JSX.Element {
  return (
    <>
      <SizeFields settings={settings} save={save} />
      <AllowlistField
        label="Allowed hosts"
        hosts={settings.allowlist}
        onSave={(allowlist) => save({ allowlist })}
      />
    </>
  )
}

/** Max running, CPU and memory side by side, their boxes on one line. */
function SizeFields({ settings, save }: FieldsProps): React.JSX.Element {
  return (
    <div className="settings-section__row">
      <NumberField
        label="Max running"
        field="maxRunning"
        range={[1, 16]}
        suffix="at once"
        hint="At the limit, a new one waits until you stop one."
        {...{ settings, save }}
      />
      <NumberField
        label="CPU per environment"
        field="cpus"
        range={[1, 16]}
        suffix="cores"
        {...{ settings, save }}
      />
      <NumberField
        label="Memory per environment"
        field="memoryGb"
        range={[1, 64]}
        suffix="GB"
        {...{ settings, save }}
      />
    </div>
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
  suffix: string
  hint?: string
  settings: Value
  save: (patch: Partial<Value>) => void
}

/** A whole number in its range, saved when the box loses focus. */
function NumberField({ label, field, range, suffix, hint, settings, save }: NumberFieldProps) {
  const [min, max] = range
  return (
    <div className="settings-section__field">
      <label className="settings-section__label">{label}</label>
      <span className="environments-settings__number">
        <input
          type="number"
          aria-label={label}
          className="settings-section__input environments-settings__input"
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
        <span className="environments-settings__suffix">{suffix}</span>
      </span>
      {hint && <span className="settings-section__hint">{hint}</span>}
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
