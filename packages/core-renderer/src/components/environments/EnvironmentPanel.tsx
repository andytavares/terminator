import React, { useEffect, useState } from 'react'
import { CircleX, Copy, ExternalLink, Pause, RotateCcw, X, type LucideIcon } from 'lucide-react'
import {
  Button,
  Chip,
  IconButton,
  RelativeTime,
  StateTag,
  type StateTagState,
  Tab,
  TabList,
  TabPanel,
  TabsRoot,
} from '@terminator/extension-ui'
import {
  useEnvironmentsStore,
  environmentForWorktree,
  type EnvironmentPanelTab,
} from '../../stores/environments.store'
import { useSettingsStore } from '../../stores/settings.store'
import { openLinkExternally } from '../home/thread-actions'
import { ResetEnvironmentDialog, StopEnvironmentButton } from './StopEnvironmentButton'
import { useWorktreeName, useWorktreeWorkspace } from './use-worktree-name'
import { uptimeLabel, uptimeSentence } from './uptime'
import { useNow } from '../session/useNow'
import type {
  EgressEvent,
  Environment,
  EnvBackend,
} from '../../../../core-shared/src/schemas/environment.schema'
// The drawer's frame is the issue drawer's, so the two stay alike.
import '../integrations/IssueDrawer.css'
import './EnvironmentPanel.css'

const LOG_REFRESH_MS = 3_000
const LOG_TAIL_BYTES = 4_000

const BACKEND_NAMES: Record<EnvBackend, string> = { 'apple-container': 'Apple container' }

export interface EnvironmentPanelProps {
  worktree: string
  onClose: () => void
}

/** The last of the log, read again every few seconds while `following`. */
export function useEnvironmentLog(worktree: string, following = true): string {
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
    const timer = following ? setInterval(read, LOG_REFRESH_MS) : undefined
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [worktree, following])
  return text
}

interface BlockedHost {
  host: string
  tries: number
  last: string
}

/** One entry per refused host, with how often it tried and when it last did, newest first. */
function refusalsByHost(events: EgressEvent[]): BlockedHost[] {
  const byHost = new Map<string, BlockedHost>()
  for (const { host, at } of events) {
    const seen = byHost.get(host)
    byHost.set(host, {
      host,
      tries: (seen?.tries ?? 0) + 1,
      last: seen && seen.last > at ? seen.last : at,
    })
  }
  return [...byHost.values()].sort((a, b) => b.last.localeCompare(a.last))
}

interface AllowedHost {
  host: string
  uses: number
}

/** One entry per host the gateway let through, with how often, most used first. */
function usesByHost(events: EgressEvent[]): AllowedHost[] {
  const uses = new Map<string, number>()
  for (const { host, action } of events)
    if (action === 'allow') uses.set(host, (uses.get(host) ?? 0) + 1)
  return [...uses].map(([host, count]) => ({ host, uses: count })).sort((a, b) => b.uses - a.uses)
}

interface Egress {
  blocked: BlockedHost[]
  allowed: AllowedHost[]
}

async function readEgress(worktree: string): Promise<Egress | null> {
  const { egress } = window.electronAPI.environments
  const [refused, all] = await Promise.all([
    egress({ worktree, blockedOnly: true }),
    egress({ worktree, blockedOnly: false }),
  ])
  if (!('data' in refused) || !('data' in all)) return null
  return { blocked: refusalsByHost(refused.data), allowed: usesByHost(all.data) }
}

/** The hosts the gateway refused and let through; read again when the count of refusals changes.
 *  Refusals are read on their own, so allowed traffic never crowds them out of the event limit. */
function useEgress(worktree: string, blocked: number): Egress {
  const [egress, setEgress] = useState<Egress>({ blocked: [], allowed: [] })
  useEffect(() => {
    let cancelled = false
    void readEgress(worktree)
      .then((read) => {
        if (!cancelled && read !== null) setEgress(read)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [worktree, blocked])
  return egress
}

export function EnvironmentPanel({
  worktree,
  onClose,
}: EnvironmentPanelProps): React.JSX.Element | null {
  const env = useEnvironmentsStore((s) => environmentForWorktree(s.environments, worktree))
  const egress = useEgress(worktree, env?.blocked ?? 0)
  if (env === null) return null
  return (
    <aside className="issue-drawer environment-panel" aria-label="Environment">
      <PanelHeader env={env} onClose={onClose} />
      <PanelTabs env={env} egress={egress} />
    </aside>
  )
}

const STATE_TAGS: Record<
  Environment['state'],
  { state: StateTagState; label: string; icon?: LucideIcon }
> = {
  up: { state: 'ready', label: 'Up' },
  starting: { state: 'attention', label: 'Starting' },
  stopping: { state: 'attention', label: 'Stopping' },
  failed: { state: 'blocking', label: 'Failed', icon: CircleX },
  down: { state: 'neutral', label: 'Stopped' },
}

/** The state in words, with how long it has been up. */
export function EnvironmentStateTag({ env }: { env: Environment }): React.JSX.Element {
  const now = useNow()
  const { state, label, icon } = STATE_TAGS[env.state]
  const uptime = env.state === 'up' ? uptimeLabel(env.startedAt, now) : null
  return <StateTag state={state} label={uptime ?? label} icon={icon} />
}

/** The workspace's name on a chip, with the colour the operator picked for it. */
export function WorkspaceChip({ name, color }: { name: string; color: string | null }) {
  // The workspace's own colour is data the operator picked, so it cannot be a token.
  const swatch = color ? { background: color } : undefined
  return <Chip icon={<i className="environment-chip__swatch" style={swatch} />}>{name}</Chip>
}

/** "Up for 14 minutes." while up, else the state as a sentence: "Starting.". */
function panelHeadline(env: Environment, now: number): string {
  const uptime = env.state === 'up' ? uptimeSentence(env.startedAt, now) : null
  return uptime ?? `${STATE_TAGS[env.state].label}.`
}

function PanelHeader({ env, onClose }: { env: Environment; onClose: () => void }) {
  const name = useWorktreeName(env.worktree)
  const workspace = useWorktreeWorkspace(env.worktree)
  const now = useNow()
  return (
    <header className="environment-panel__top">
      <div className="environment-panel__title-row">
        <span className="environment-panel__name">{`Environment · ${name}`}</span>
        {workspace && <WorkspaceChip name={workspace.name} color={workspace.color} />}
        <IconButton icon={X} label="Close" onClick={onClose} />
      </div>
      <h2 className="environment-panel__headline">{panelHeadline(env, now)}</h2>
      <p className="environment-panel__about">
        A Linux VM runs this worktree&apos;s code, services and checks. Its gateway decides what it
        can reach.
      </p>
      <PanelActions env={env} />
      <PanelResources env={env} />
    </header>
  )
}

/** What the environment runs on and its size, one hairline row each. */
function PanelResources({ env }: { env: Environment }): React.JSX.Element {
  const size = useSettingsStore((s) => s.globalSettings?.environments)
  const resources: [string, string | null][] = [
    ['Runs on', BACKEND_NAMES[env.backend]],
    ['CPU, memory', size ? `${size.cpus} CPU, ${size.memoryGb} GB` : null],
    ['Address', env.ip],
  ]
  return (
    <section className="environment-panel__resources">
      <h3 className="environment-panel__section">Resources</h3>
      <ul aria-label="Resources" className="environment-panel__resource-list">
        {resources.map(
          ([name, value]) =>
            value !== null && (
              <li key={name}>
                <span className="environment-panel__resource-name">{name}</span>
                <span className="environment-panel__resource-value">{value}</span>
              </li>
            )
        )}
      </ul>
    </section>
  )
}

function PanelActions({ env }: { env: Environment }): React.JSX.Element {
  const [asking, setAsking] = useState(false)
  const { url } = env
  return (
    <div className="environment-panel__actions">
      <Button
        variant="primary"
        icon={ExternalLink}
        disabled={url === null}
        onClick={() => url && openLinkExternally(url)}
      >
        Open preview
      </Button>
      <Button icon={RotateCcw} onClick={() => setAsking(true)}>
        Reset
      </Button>
      <span className="environment-panel__spacer" />
      {env.state !== 'down' && <StopEnvironmentButton worktree={env.worktree} />}
      {asking && (
        <ResetEnvironmentDialog worktree={env.worktree} onClose={() => setAsking(false)} />
      )}
    </div>
  )
}

function PanelTabs({ env, egress }: { env: Environment; egress: Egress }) {
  const hosts = egress.blocked
  const tab = useEnvironmentsStore((s) => s.panelTab)
  const select = (next: EnvironmentPanelTab) =>
    useEnvironmentsStore.getState().openPanel(env.worktree, next)
  return (
    <TabsRoot selectedId={tab} onSelect={select}>
      <TabList label="Environment sections" className="environment-panel__tabs">
        <Tab id="network" accessibleName={`Network, ${hosts.length}`}>
          Network <span className="tmui-tabs__count">{hosts.length}</span>
        </Tab>
        <Tab id="log">Log</Tab>
        <Tab id="ports" accessibleName={`Ports, ${env.ports.length}`}>
          Ports <span className="tmui-tabs__count">{env.ports.length}</span>
        </Tab>
      </TabList>
      <TabPanel id="network" className="environment-panel__body">
        <NetworkTab worktree={env.worktree} egress={egress} />
      </TabPanel>
      <TabPanel id="log" className="environment-panel__body">
        <LogTab worktree={env.worktree} />
      </TabPanel>
      <TabPanel id="ports" className="environment-panel__body">
        <PortsTab ports={env.ports} />
      </TabPanel>
    </TabsRoot>
  )
}

function NetworkTab({ worktree, egress }: { worktree: string; egress: Egress }) {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const hosts = egress.blocked.filter(({ host }) => !kept.has(host))
  return (
    <>
      {hosts.length === 0 ? (
        <p className="environment-panel__empty">Nothing was blocked.</p>
      ) : (
        <BlockedHosts
          worktree={worktree}
          hosts={hosts}
          onKeep={(host) => setKept((now) => new Set(now).add(host))}
        />
      )}
      {egress.allowed.length > 0 && <AllowedHostsTable hosts={egress.allowed} />}
    </>
  )
}

interface BlockedHostsProps {
  worktree: string
  hosts: BlockedHost[]
  onKeep: (host: string) => void
}

function BlockedHosts({ worktree, hosts, onKeep }: BlockedHostsProps): React.JSX.Element {
  const workspace = useWorktreeWorkspace(worktree)
  const [error, setError] = useState<string | null>(null)
  const allow = async (host: string): Promise<void> => {
    const result = await window.electronAPI.environments.allowHost({ worktree, host })
    setError('error' in result ? result.message : null)
  }
  return (
    <>
      <p className="environment-panel__lead">
        {`The gateway refused these hosts. Allow adds a host to ${workspace?.name ?? 'the workspace'}'s allowed hosts.`}
      </p>
      <BlockedHostsTable hosts={hosts} onAllow={(host) => void allow(host)} onKeep={onKeep} />
      {error && <p className="environment-panel__error">{error}</p>}
    </>
  )
}

function AllowedHostsTable({ hosts }: { hosts: AllowedHost[] }): React.JSX.Element {
  return (
    <table className="environment-panel__hosts" aria-label="Allowed hosts">
      <thead>
        <tr>
          <th scope="col">Allowed host</th>
          <th scope="col">Uses</th>
        </tr>
      </thead>
      <tbody>
        {hosts.map(({ host, uses }) => (
          <tr key={host}>
            <td className="environment-panel__host">{host}</td>
            <td className="environment-panel__num">{uses}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

interface BlockedHostsTableProps {
  hosts: BlockedHost[]
  onAllow: (host: string) => void
  onKeep: (host: string) => void
}

function HostAnswers(props: Omit<BlockedHostsTableProps, 'hosts'> & { host: string }) {
  return (
    <td className="environment-panel__allow">
      <Button size="sm" onClick={() => props.onAllow(props.host)}>
        Allow
      </Button>
      <Button size="sm" variant="ghost" onClick={() => props.onKeep(props.host)}>
        Keep blocked
      </Button>
    </td>
  )
}

function BlockedHostsTable({ hosts, onAllow, onKeep }: BlockedHostsTableProps): React.JSX.Element {
  return (
    <table className="environment-panel__hosts">
      <thead>
        <tr>
          <th scope="col">Host</th>
          <th scope="col">Tries</th>
          <th scope="col">Last</th>
          <th scope="col" aria-label="Answer" />
        </tr>
      </thead>
      <tbody>
        {hosts.map(({ host, tries, last }) => (
          <tr key={host} aria-label={host}>
            <td className="environment-panel__host">{host}</td>
            <td className="environment-panel__num">{tries}</td>
            <td className="environment-panel__num">
              <RelativeTime value={last} />
            </td>
            <HostAnswers host={host} onAllow={onAllow} onKeep={onKeep} />
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function LogTab({ worktree }: { worktree: string }): React.JSX.Element {
  const [following, setFollowing] = useState(true)
  const log = useEnvironmentLog(worktree, following)
  return (
    <>
      <div className="environment-panel__logbar">
        <span className="environment-panel__logbar-text">Last 4 KB, refreshed every 3 s</span>
        <Button
          size="sm"
          icon={Pause}
          aria-pressed={following}
          onClick={() => setFollowing((on) => !on)}
        >
          Following
        </Button>
        <Button size="sm" icon={Copy} onClick={() => void navigator.clipboard.writeText(log)}>
          Copy
        </Button>
      </div>
      <LogLines text={log} />
    </>
  )
}

const TIMESTAMP = /^(\[\d{2}:\d{2}:\d{2}\])\s?(.*)$/

function LogLine({ line, newest }: { line: string; newest: boolean }): React.JSX.Element {
  const stamped = TIMESTAMP.exec(line)
  return (
    <div className="environment-panel__log-line" data-newest={newest || undefined}>
      {stamped ? (
        <>
          <span className="environment-panel__log-time">{stamped[1]}</span> {stamped[2]}
        </>
      ) : (
        line
      )}
    </div>
  )
}

function LogLines({ text }: { text: string }): React.JSX.Element {
  const lines = text.split('\n').filter((line) => line.trim() !== '')
  if (lines.length === 0) return <pre className="environment-panel__log">No output yet.</pre>
  return (
    <pre className="environment-panel__log">
      {lines.map((line, index) => (
        <LogLine key={index} line={line} newest={index === lines.length - 1} />
      ))}
    </pre>
  )
}

function PortsTab({ ports }: { ports: number[] }): React.JSX.Element {
  if (ports.length === 0) return <p className="environment-panel__empty">No ports open.</p>
  return (
    <ul className="environment-panel__ports">
      {ports.map((port) => {
        // Every forwarded port is published on the Mac (apple-container.ts).
        const url = `http://localhost:${port}`
        return (
          <li key={port}>
            <a
              className="environment-panel__link"
              href={url}
              onClick={(event) => {
                event.preventDefault()
                openLinkExternally(url)
              }}
            >
              {`localhost:${port}`}
            </a>
          </li>
        )
      })}
    </ul>
  )
}
