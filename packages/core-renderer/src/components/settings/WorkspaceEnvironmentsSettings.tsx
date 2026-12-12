import React, { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import { useSettingsStore } from '../../stores/settings.store'
import { AllowlistField } from './EnvironmentsSettings'
import type {
  EgressSecret,
  WorkspaceEnvironments,
} from '../../../../core-shared/src/schemas/environment.schema'
import './SettingsPanel.css'
import './QuickActionsSettings.css'

const NO_RULES: WorkspaceEnvironments = { allowlist: [], secrets: [], mcp: [] }
const SECRET_NAME = /^[A-Z][A-Z0-9_]*$/

/** The names that have a value kept in main. The values themselves never come here. */
function useStoredSecretNames(workspaceId: string, refreshOn: unknown): string[] {
  const [names, setNames] = useState<string[]>([])
  useEffect(() => {
    let cancelled = false
    void window.electronAPI.environments
      .secretNames({ workspaceId })
      .then((result) => {
        if (!cancelled && 'data' in result) setNames(result.data)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [workspaceId, refreshOn])
  return names
}

/** This workspace's rules, and a save that changes some and keeps the rest. */
function useWorkspaceRules(workspaceId: string) {
  const rules = useSettingsStore((s) => s.workspaceSettings.get(workspaceId)?.environments)
  const update = useSettingsStore((s) => s.updateWorkspaceEnvironments)
  const current = rules ?? NO_RULES
  const save = (next: Partial<WorkspaceEnvironments>): Promise<void> =>
    update(workspaceId, { ...current, ...next })
  return { current, save }
}

export function WorkspaceEnvironmentsSettings({
  workspaceId,
}: {
  workspaceId: string
}): React.JSX.Element {
  const { current, save } = useWorkspaceRules(workspaceId)
  const [saved, setSaved] = useState(0)
  const stored = useStoredSecretNames(workspaceId, saved)
  const addSecrets = async (secrets: EgressSecret[]): Promise<void> => {
    await save({ secrets })
    setSaved((n) => n + 1)
  }
  const removeSecret = async (name: string): Promise<void> => {
    await save({ secrets: current.secrets.filter((s) => s.name !== name) })
    await window.electronAPI.environments.deleteSecret({ workspaceId, name })
  }
  return (
    <div className="settings-section">
      <h3 className="settings-section__title">Environments</h3>
      <AllowlistField
        label="Extra allowed hosts"
        hosts={current.allowlist}
        onSave={(allowlist) => void save({ allowlist })}
      />
      <SecretList secrets={current.secrets} stored={stored} onRemove={removeSecret} />
      <SecretForm workspaceId={workspaceId} secrets={current.secrets} onAdded={addSecrets} />
    </div>
  )
}

interface SecretListProps {
  secrets: EgressSecret[]
  stored: string[]
  onRemove: (name: string) => Promise<void>
}

function SecretList({ secrets, stored, onRemove }: SecretListProps): React.JSX.Element {
  return (
    <>
      <h4 className="settings-section__label">Secrets the gateway adds</h4>
      {secrets.length === 0 && <p className="settings-section__empty">None yet.</p>}
      <ul className="qa-settings-list">
        {secrets.map((secret) => (
          <li key={secret.name} className="qa-settings-list__row">
            <span className="qa-settings-list__label">{secret.name}</span>
            <code className="qa-settings-list__body">{secret.hosts.join(', ')}</code>
            <span className="settings-section__hint">
              {stored.includes(secret.name) ? 'Value stored' : 'No value yet'}
            </span>
            <button
              type="button"
              className="settings-section__btn-link"
              aria-label={`Remove ${secret.name}`}
              onClick={() => void onRemove(secret.name)}
            >
              <X size={12} />
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

interface Draft {
  name: string
  hosts: string
  value: string
}

const EMPTY_DRAFT: Draft = { name: '', hosts: '', value: '' }

const DRAFT_FIELDS: Array<{ key: keyof Draft; label: string; placeholder: string; type?: string }> =
  [
    { key: 'name', label: 'Name', placeholder: 'e.g. GITHUB_TOKEN' },
    { key: 'hosts', label: 'Hosts', placeholder: 'e.g. api.github.com' },
    { key: 'value', label: 'Value', placeholder: 'Paste the secret', type: 'password' },
  ]

const hostsOf = (text: string): string[] => text.split(/[\s,]+/).filter(Boolean)

const canAdd = (d: Draft): boolean =>
  SECRET_NAME.test(d.name) && hostsOf(d.hosts).length > 0 && d.value.length > 0

/** Keeps the value in main and returns the mapping to save, or the reason it failed. */
async function storeSecret(workspaceId: string, draft: Draft): Promise<EgressSecret | string> {
  const result = await window.electronAPI.environments.setSecret({
    workspaceId,
    name: draft.name,
    value: draft.value,
  })
  if ('error' in result) return result.message
  return { name: draft.name, hosts: hostsOf(draft.hosts) }
}

interface SecretFormProps {
  workspaceId: string
  secrets: EgressSecret[]
  onAdded: (secrets: EgressSecret[]) => Promise<void>
}

function SecretForm({ workspaceId, secrets, onAdded }: SecretFormProps): React.JSX.Element {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [error, setError] = useState<string | null>(null)
  const addSecret = async (): Promise<void> => {
    const stored = await storeSecret(workspaceId, draft)
    if (typeof stored === 'string') return setError(stored)
    await onAdded([...secrets.filter((s) => s.name !== stored.name), stored])
    setDraft(EMPTY_DRAFT)
    setError(null)
  }
  return (
    <div className="qa-settings-form">
      <div className="settings-section__secret-row">
        <SecretDraftFields draft={draft} onChange={setDraft} />
        <Button disabled={!canAdd(draft)} onClick={() => void addSecret()}>
          Add secret
        </Button>
      </div>
      <span className="settings-section__hint">Split hosts with commas or spaces.</span>
      {error && <p className="qa-settings-form__error">{error}</p>}
    </div>
  )
}

function SecretDraftFields(props: {
  draft: Draft
  onChange: (draft: Draft) => void
}): React.JSX.Element {
  return (
    <>
      {DRAFT_FIELDS.map(({ key, label, placeholder, type }) => (
        <div className="settings-section__field" key={key}>
          <label className="settings-section__label" htmlFor={`secret-${key}`}>
            {label}
          </label>
          <input
            id={`secret-${key}`}
            className="settings-section__input"
            placeholder={placeholder}
            type={type}
            autoComplete="off"
            value={props.draft[key]}
            onChange={(e) => props.onChange({ ...props.draft, [key]: e.target.value })}
          />
        </div>
      ))}
    </>
  )
}
