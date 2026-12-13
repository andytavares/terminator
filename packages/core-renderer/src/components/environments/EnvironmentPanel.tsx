import React, { useEffect, useState } from 'react'
import { ExternalLink, RotateCcw, X } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import { useEnvironmentsStore, environmentForWorktree } from '../../stores/environments.store'
import { useSettingsStore } from '../../stores/settings.store'
import { openLinkExternally } from '../home/thread-actions'
import { ConfirmDialog } from '../ConfirmDialog'
import { StopEnvironmentButton } from './StopEnvironmentButton'
import { useWorktreeName } from './use-worktree-name'
import { environmentLineOf } from './environment-line'
import type { Environment } from '../../../../core-shared/src/schemas/environment.schema'
// The drawer's frame, close button and text box are the issue drawer's, so the two stay alike.
import '../integrations/IssueDrawer.css'
import './EnvironmentPanel.css'

const LOG_REFRESH_MS = 3_000
const LOG_TAIL_BYTES = 4_000

export interface EnvironmentPanelProps {
  worktree: string
  onClose: () => void
}

/** The last of the log, read again while the panel is open. */
function useEnvironmentLog(worktree: string): string {
  const [text, setText] = useState('')
  useEffect(() => {
    let cancelled = false
    const read = (): void => {
      void window.electronAPI.environments
        .logs({ worktree, tailBytes: LOG_TAIL_BYTES })
        .then((result) => {
          if (!cancelled && 'data' in result) setText(result.data.text)
        })
        .catch(() => {})
    }
    read()
    const timer = setInterval(read, LOG_REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [worktree])
  return text
}

/** The hosts the gateway refused, each once; read again when the count of refusals changes. */
function useBlockedHosts(worktree: string, blocked: number): string[] {
  const [hosts, setHosts] = useState<string[]>([])
  useEffect(() => {
    let cancelled = false
    void window.electronAPI.environments
      .egress({ worktree, blockedOnly: true })
      .then((result) => {
        if (!cancelled && 'data' in result) setHosts([...new Set(result.data.map((e) => e.host))])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [worktree, blocked])
  return hosts
}

export function EnvironmentPanel({
  worktree,
  onClose,
}: EnvironmentPanelProps): React.JSX.Element | null {
  const env = useEnvironmentsStore((s) => environmentForWorktree(s.environments, worktree))
  const log = useEnvironmentLog(worktree)
  const hosts = useBlockedHosts(worktree, env?.blocked ?? 0)
  if (env === null) return null
  return (
    <aside className="issue-drawer" aria-label="Environment">
      <PanelHeader env={env} onClose={onClose} />
      <PortsSection ports={env.ports} />
      <BlockedSection worktree={worktree} hosts={hosts} />
      <section className="environment-panel__section">
        <h3 className="environment-panel__heading">Log</h3>
        <pre className="issue-drawer__context environment-panel__log">
          {log || 'No output yet.'}
        </pre>
      </section>
    </aside>
  )
}

function PanelHeader({ env, onClose }: { env: Environment; onClose: () => void }) {
  const name = useWorktreeName(env.worktree)
  const size = useSettingsStore((s) => s.globalSettings?.environments)
  const line = environmentLineOf(env)
  return (
    <header className="environment-panel__top">
      <div className="environment-panel__title-row">
        <span className="environment-panel__name">{name}</span>
        <button className="issue-drawer__icon-btn" title="Close" onClick={onClose}>
          <X />
        </button>
      </div>
      <div className="environment-panel__facts">
        <span>{env.backend}</span>
        {size && <span>{`${size.cpus} CPU · ${size.memoryGb} GB`}</span>}
      </div>
      {line && <p className="environment-panel__state">{line.text}</p>}
      <PanelActions env={env} />
    </header>
  )
}

function PreviewButton({ url }: { url: string | null }): React.JSX.Element {
  return (
    <Button
      icon={ExternalLink}
      disabled={url === null}
      onClick={() => url && openLinkExternally(url)}
    >
      Open preview
    </Button>
  )
}

function PanelActions({ env }: { env: Environment }): React.JSX.Element {
  const [asking, setAsking] = useState(false)
  return (
    <div className="environment-panel__actions">
      <PreviewButton url={env.url} />
      <Button icon={RotateCcw} onClick={() => setAsking(true)}>
        Reset
      </Button>
      {env.state !== 'down' && <StopEnvironmentButton worktree={env.worktree} />}
      {asking && (
        <ConfirmDialog
          title="Reset this environment?"
          description="It is rebuilt from the cached image. Anything stored only inside it is lost."
          confirmLabel="Reset"
          danger
          onConfirm={() => {
            void window.electronAPI.environments.reset({ worktree: env.worktree })
            setAsking(false)
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  )
}

function PortsSection({ ports }: { ports: number[] }): React.JSX.Element {
  return (
    <section className="environment-panel__section">
      <h3 className="environment-panel__heading">Ports</h3>
      {ports.length === 0 ? (
        <p className="environment-panel__empty">No ports open.</p>
      ) : (
        <ul className="environment-panel__ports">
          {ports.map((port) => (
            <li key={port}>{`:${port}`}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

function BlockedSection({ worktree, hosts }: { worktree: string; hosts: string[] }) {
  const [error, setError] = useState<string | null>(null)
  const allow = async (host: string): Promise<void> => {
    const result = await window.electronAPI.environments.allowHost({ worktree, host })
    setError('error' in result ? result.message : null)
  }
  return (
    <section className="environment-panel__section">
      <h3 className="environment-panel__heading">Blocked</h3>
      {hosts.length === 0 && <p className="environment-panel__empty">Nothing was blocked.</p>}
      {hosts.map((host) => (
        <div key={host} className="environment-panel__blocked">
          <span className="environment-panel__host">{host}</span>
          <Button onClick={() => void allow(host)}>Allow for this workspace</Button>
        </div>
      ))}
      {error && <p className="environment-panel__error">{error}</p>}
    </section>
  )
}
