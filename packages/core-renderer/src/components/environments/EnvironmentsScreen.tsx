import React, { useMemo, useState } from 'react'
import {
  Box,
  CircleX,
  Ellipsis,
  Info,
  PanelRight,
  Play,
  ScrollText,
  Shield,
  Square,
} from 'lucide-react'
import {
  Button,
  Chip,
  EmptyState,
  IconButton,
  Menu,
  MenuItem,
  SegmentedControl,
  StatusDot,
  type StatusTone,
} from '@terminator/extension-ui'
import {
  environmentForWorktree,
  useEnvironmentsStore,
  type EnvironmentPanelTab,
} from '../../stores/environments.store'
import { useSettingsStore } from '../../stores/settings.store'
import { useSettingsPanel } from '../../stores/settings-panel.store'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { useHomeDir } from '../../hooks/useHomeDir'
import { abbreviatePath } from '../../sidebar/branch-display'
import { currentSessionFacts, useSessionFacts } from '../session/useSessionFacts'
import { revealSession } from '../../terminal/navigate-to-session'
import { resumeSession } from '../../terminal/start-session'
import { openLinkExternally } from '../home/thread-actions'
import { ConfirmDialog } from '../ConfirmDialog'
import { ResetEnvironmentDialog, StopEnvironmentDialog } from './StopEnvironmentButton'
import { EnvironmentStateTag, WorkspaceChip, useEnvironmentLog } from './EnvironmentPanel'
import {
  environmentRowsOf,
  type EnvironmentRow,
  type EnvironmentSession,
  type EnvironmentSessionState,
} from './environment-rows'
import '../screen-chrome.css'
import './EnvironmentsScreen.css'
import {
  isRunningEnvironment,
  type Environment,
  type EnvironmentsSettings,
} from '../../../../core-shared/src/schemas/environment.schema'

type View = 'active' | 'all'

/** Every environment, or only those not down, joined to its workspace and sessions. */
function useEnvironmentRows(all: boolean): EnvironmentRow[] {
  const environments = useEnvironmentsStore((s) => s.environments)
  const facts = useSessionFacts()
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const projectsByWorkspaceId = useWorkspaceStore((s) => s.projectsByWorkspaceId)
  return useMemo(
    () => environmentRowsOf({ workspaces, projectsByWorkspaceId }, { environments, facts, all }),
    [environments, facts, workspaces, projectsByWorkspaceId, all]
  )
}

const showPanelOn = (worktree: string, tab?: EnvironmentPanelTab) =>
  useEnvironmentsStore.getState().openPanel(worktree, tab)

const start = (worktree: string) => void window.electronAPI.environments.up({ worktree })

const openEnvironmentSettings = () => useSettingsPanel.getState().open('terminal')

export function EnvironmentsScreen(): React.JSX.Element | null {
  const [view, setView] = useState<View>('active')
  const rows = useEnvironmentRows(view === 'all')
  const settings = useSettingsStore((s) => s.globalSettings?.environments)
  if (!settings) return null
  return (
    <div className="wall environments-screen">
      <EnvironmentsBar view={view} onView={setView} maxRunning={settings.maxRunning} />
      {rows.length === 0 ? (
        <EmptyEnvironments settings={settings} onShowAll={() => setView('all')} />
      ) : (
        <>
          <EnvironmentsTable rows={rows} />
          <SizeNote settings={settings} />
        </>
      )}
    </div>
  )
}

interface BarProps {
  view: View
  onView: (view: View) => void
  maxRunning: number
}

/** "2 environments are up.": the page's headline. */
function headlineWords(environments: Environment[]): string {
  const up = environments.filter((e) => e.state === 'up').length
  if (up === 0) return 'No environment is up.'
  return up === 1 ? '1 environment is up.' : `${up} environments are up.`
}

function EnvironmentsBar({ view, onView, maxRunning }: BarProps): React.JSX.Element {
  const environments = useEnvironmentsStore((s) => s.environments)
  const active = environments.filter((e) => e.state !== 'down').length
  return (
    <header className="wall__head">
      <div className="wall__head-text">
        <h1 className="wall__headline">{headlineWords(environments)}</h1>
        <SlotMeter environments={environments} maxRunning={maxRunning} />
      </div>
      <SegmentedControl
        label="Show"
        size="sm"
        value={view}
        onChange={onView}
        options={[
          { value: 'active', label: `Active ${active}` },
          { value: 'all', label: `All ${environments.length}` },
        ]}
      />
      <StopAllButton disabled={!environments.some(isRunningEnvironment)} />
    </header>
  )
}

type SlotFill = 'up' | 'starting' | 'free'

/** One cell per slot under Max running: up first, then starting, then the free ones. */
function slotFills(environments: Environment[], maxRunning: number): SlotFill[] {
  const up = environments.filter((e) => e.state === 'up').length
  const starting = environments.filter(isRunningEnvironment).length - up
  return Array.from({ length: maxRunning }, (_, index) => {
    if (index < up) return 'up'
    return index < up + starting ? 'starting' : 'free'
  })
}

function SlotMeter(props: { environments: Environment[]; maxRunning: number }) {
  const { environments, maxRunning } = props
  const running = environments.filter(isRunningEnvironment).length
  const label = `${running} of ${maxRunning} slots in use`
  return (
    <span className="environments-screen__slots">
      <span role="meter" aria-label={label} aria-valuenow={running} aria-valuemax={maxRunning}>
        {slotFills(environments, maxRunning).map((fill, index) => (
          <i
            key={index}
            className={`environments-screen__slot environments-screen__slot--${fill}`}
          />
        ))}
      </span>
      <span aria-hidden="true">{label}</span>
    </span>
  )
}

/** Stops every environment after asking once. */
function StopAllButton({ disabled }: { disabled: boolean }): React.JSX.Element {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button variant="danger" icon={Square} disabled={disabled} onClick={() => setAsking(true)}>
        Stop all
      </Button>
      {asking && (
        <ConfirmDialog
          title="Stop every environment?"
          description="Every VM stops. Anything stored only inside them is lost."
          confirmLabel="Stop all"
          danger
          onConfirm={() => {
            void window.electronAPI.environments.stopAll()
            setAsking(false)
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  )
}

/** A greyed environment row that shows what runs here. */
function ExampleEnvironment(): React.JSX.Element {
  return (
    <div
      className="wall__example wall__example-row environments-screen__example"
      aria-hidden="true"
    >
      <b className="environments-screen__branch">feat/rate-limits</b>
      <span className="environments-screen__muted">Up 3h 12m</span>
      <span className="environments-screen__link">localhost:3000</span>
    </div>
  )
}

function EmptyEnvironments(props: { settings: EnvironmentsSettings; onShowAll: () => void }) {
  const { settings, onShowAll } = props
  const stopped = useEnvironmentsStore((s) => s.environments.length)
  const action =
    stopped > 0
      ? { label: `Show all (${stopped} stopped)`, onSelect: onShowAll }
      : { label: 'Open settings', onSelect: openEnvironmentSettings }
  return (
    <div className="environments-screen__empty">
      <ExampleEnvironment />
      <EmptyState
        icon={Box}
        heading="No environment is running"
        description="An environment starts from a worktree's .devcontainer/devcontainer.json, from the line above an agent's chat box."
        actions={[action]}
        hint={`Each one gets ${settings.cpus} CPU and ${settings.memoryGb} GB, and up to ${settings.maxRunning} run at once.`}
      />
    </div>
  )
}

function SizeNote({ settings }: { settings: EnvironmentsSettings }): React.JSX.Element {
  return (
    <p className="environments-screen__note">
      <Info aria-hidden="true" />
      <span>{`Each environment gets ${settings.cpus} CPU and ${settings.memoryGb} GB.`}</span>
      <Button variant="ghost" size="sm" onClick={openEnvironmentSettings}>
        Change in Settings
      </Button>
    </p>
  )
}

function EnvironmentsTable({ rows }: { rows: EnvironmentRow[] }): React.JSX.Element {
  const homeDir = useHomeDir()
  return (
    <div className="environments-screen__scroll">
      <table aria-label="Environments" className="environments-screen__table">
        <thead>
          <tr>
            <th scope="col">Environment</th>
            <th scope="col">State</th>
            <th scope="col">Preview</th>
            <th scope="col">Network</th>
            <th scope="col">Sessions</th>
            <th scope="col" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <EnvironmentItem key={row.worktree} row={row} homeDir={homeDir} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function EnvironmentItem({ row, homeDir }: { row: EnvironmentRow; homeDir: string | undefined }) {
  const env = useEnvironmentsStore((s) => environmentForWorktree(s.environments, row.worktree))
  if (env === null) return null
  return (
    <>
      <tr aria-label={row.branch} className="environments-screen__row" data-state={env.state}>
        <NameCell row={row} homeDir={homeDir} />
        <td>
          <EnvironmentStateTag env={env} />
        </td>
        <PreviewCell env={env} />
        <NetworkCell env={env} />
        <SessionsCell sessions={row.sessions} />
        <ActionsCell env={env} branch={row.branch} />
      </tr>
      {env.state === 'starting' && <NewestLogLine worktree={env.worktree} />}
      {env.state === 'failed' && <FailedCallout env={env} />}
    </>
  )
}

const lastFolder = (path: string) => path.split('/').filter(Boolean).pop() ?? path

function NameCell(props: { row: EnvironmentRow; homeDir: string | undefined }) {
  const { row, homeDir } = props
  return (
    <td>
      <div className="environments-screen__name">
        <span className="environments-screen__name-line">
          <b className="environments-screen__branch">{row.branch}</b>
          <PlaceChip row={row} />
        </span>
        <PathLine row={row} homeDir={homeDir} />
      </div>
    </td>
  )
}

/** The workspace the worktree is in, else the repo it comes from, else nothing. */
function PlaceChip({ row }: { row: EnvironmentRow }): React.JSX.Element | null {
  if (row.workspaceName)
    return <WorkspaceChip name={row.workspaceName} color={row.workspaceColor} />
  if (row.repoRoot) return <Chip>{lastFolder(row.repoRoot)}</Chip>
  return null
}

/** Where the repo folder sits in the shown path: as many folders from the end as the worktree is below it. */
function repoFolderIndex({ worktree, repoRoot }: EnvironmentRow, count: number): number {
  if (repoRoot === null) return -1
  if (worktree !== repoRoot && !worktree.startsWith(`${repoRoot}/`)) return -1
  return count - 1 - worktree.slice(repoRoot.length).split('/').filter(Boolean).length
}

/** The whole path, breaking only after a '/', with the repo folder and the last folder brighter. */
function PathLine(props: { row: EnvironmentRow; homeDir: string | undefined }) {
  const { row, homeDir } = props
  const names = abbreviatePath(row.worktree, homeDir).split('/')
  const repoIndex = repoFolderIndex(row, names.length)
  const last = names.length - 1
  return (
    <span className="environments-screen__path" title={row.worktree}>
      {names.map((name, index) => (
        <PathFolder key={index} name={name} bright={index === repoIndex || index === last}>
          {index < last && '/'}
        </PathFolder>
      ))}
    </span>
  )
}

/** One folder of the path, then its '/' and the break it allows. */
function PathFolder(props: { name: string; bright: boolean; children: React.ReactNode }) {
  const { name, bright, children } = props
  return (
    <>
      <span className={bright ? 'environments-screen__path-key' : undefined}>{name}</span>
      {children}
      {children && <wbr />}
    </>
  )
}

const Faint = ({ children }: { children: string }) => (
  <span className="environments-screen__muted">{children}</span>
)

function PreviewCell({ env }: { env: Environment }): React.JSX.Element {
  const { url, ports } = env
  if (url === null) return <td>{<Faint>{env.state === 'starting' ? 'Not yet' : '—'}</Faint>}</td>
  return (
    <td>
      <div className="environments-screen__cell">
        <a
          className="environments-screen__link"
          href={url}
          onClick={(event) => {
            event.preventDefault()
            openLinkExternally(url)
          }}
        >
          {url.replace(/^https?:\/\//, '')}
        </a>
        {ports.length > 1 && <Faint>{`+${ports.length - 1} ports`}</Faint>}
      </div>
    </td>
  )
}

const EGRESS_WORDS: Record<NonNullable<Environment['egress']>, string> = {
  firewall: 'Firewall on',
  'proxy-only': 'Proxy only',
}

function NetworkCell({ env }: { env: Environment }): React.JSX.Element {
  if (env.blocked === 0)
    return <td>{<Faint>{env.egress ? EGRESS_WORDS[env.egress] : '—'}</Faint>}</td>
  return (
    <td>
      <Button size="sm" icon={Shield} onClick={() => showPanelOn(env.worktree, 'network')}>
        {`${env.blocked} blocked`}
      </Button>
    </td>
  )
}

const SESSION_WORDS: Record<EnvironmentSessionState, string> = {
  working: 'working',
  'needs-you': 'needs you',
  'at-prompt': 'at the prompt',
  closed: 'closed',
}

const SESSION_TONE: Record<EnvironmentSessionState, StatusTone> = {
  working: 'working',
  'needs-you': 'waiting',
  'at-prompt': 'good',
  closed: 'muted',
}

function sessionWords(session: EnvironmentSession): string {
  if (session.state === 'closed' && session.resumable) return 'closed, resumable'
  return SESSION_WORDS[session.state]
}

/** Shows an open session; brings a closed one back when it can be resumed. */
function openEnvironmentSession(session: EnvironmentSession): void {
  if (session.state !== 'closed') return revealSession(session.sessionId)
  const facts = currentSessionFacts().find((f) => f.sessionId === session.sessionId)
  if (facts !== undefined) void resumeSession(facts)
}

function SessionsCell({ sessions }: { sessions: EnvironmentSession[] }): React.JSX.Element {
  const ordered = [...sessions].sort(
    (a, b) => Number(a.state === 'closed') - Number(b.state === 'closed')
  )
  const [first] = ordered
  if (first === undefined) return <td>{<Faint>None open</Faint>}</td>
  return (
    <td>
      <div className="environments-screen__cell">
        <Button
          variant="ghost"
          size="sm"
          className="environments-screen__session"
          title={`${first.name} — ${sessionWords(first)}`}
          disabled={first.state === 'closed' && !first.resumable}
          onClick={() => openEnvironmentSession(first)}
        >
          <StatusDot tone={SESSION_TONE[first.state]} />
          <span className="environments-screen__session-name">{first.name}</span>
          <span className="environments-screen__muted">{sessionWords(first)}</span>
        </Button>
        {ordered.length > 1 && <Faint>{`+${ordered.length - 1} more`}</Faint>}
      </div>
    </td>
  )
}

/** The one action a row offers beside its menu, by state; none while failed or stopping. */
const PRIMARY_ACTIONS: Partial<
  Record<Environment['state'], (worktree: string) => React.ReactNode>
> = {
  up: (worktree) => (
    <IconButton
      icon={PanelRight}
      size="sm"
      label="Open panel"
      onClick={() => showPanelOn(worktree)}
    />
  ),
  starting: (worktree) => (
    <IconButton
      icon={ScrollText}
      size="sm"
      label="Show log"
      onClick={() => showPanelOn(worktree, 'log')}
    />
  ),
  down: (worktree) => (
    <Button size="sm" icon={Play} onClick={() => start(worktree)}>
      Start
    </Button>
  ),
}

function ActionsCell({ env, branch }: { env: Environment; branch: string }): React.JSX.Element {
  return (
    <td>
      <div className="environments-screen__actions">
        {PRIMARY_ACTIONS[env.state]?.(env.worktree)}
        {env.state !== 'down' && <RowMenu worktree={env.worktree} branch={branch} />}
      </div>
    </td>
  )
}

type Asking = 'reset' | 'stop' | null

function RowMenu({ worktree, branch }: { worktree: string; branch: string }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState<Asking>(null)
  const label = `Actions for ${branch}`
  const ask = (question: Asking) => () => {
    setOpen(false)
    setAsking(question)
  }
  const close = () => setAsking(null)
  return (
    <span className="environments-screen__menu">
      <IconButton icon={Ellipsis} size="sm" label={label} onClick={() => setOpen((v) => !v)} />
      {open && (
        <Menu label={label} align="end" onDismiss={() => setOpen(false)}>
          <MenuItem onSelect={ask('reset')}>Reset…</MenuItem>
          <MenuItem danger onSelect={ask('stop')}>
            Stop…
          </MenuItem>
        </Menu>
      )}
      {asking === 'reset' && <ResetEnvironmentDialog worktree={worktree} onClose={close} />}
      {asking === 'stop' && <StopEnvironmentDialog worktree={worktree} onClose={close} />}
    </span>
  )
}

/** The newest line the starting environment wrote, read again while it starts. */
function NewestLogLine({ worktree }: { worktree: string }): React.JSX.Element {
  const log = useEnvironmentLog(worktree)
  const newest =
    log
      .split('\n')
      .filter((line) => line.trim() !== '')
      .pop() ?? ''
  return (
    <tr className="environments-screen__detail">
      <td colSpan={6}>
        <div className="environments-screen__live">
          <span className="environments-screen__spinner" aria-hidden="true" />
          <span className="environments-screen__live-text">{newest}</span>
        </div>
      </td>
    </tr>
  )
}

function FailedCallout({ env }: { env: Environment }): React.JSX.Element {
  return (
    <tr className="environments-screen__detail">
      <td colSpan={6}>
        <div className="environments-screen__failure" role="alert">
          <CircleX aria-hidden="true" />
          <span className="environments-screen__failure-text">
            {env.reason ?? 'It stopped while starting.'}
          </span>
          <Button size="sm" icon={ScrollText} onClick={() => showPanelOn(env.worktree, 'log')}>
            Show log
          </Button>
          <Button size="sm" icon={Play} onClick={() => start(env.worktree)}>
            Start again
          </Button>
        </div>
      </td>
    </tr>
  )
}
