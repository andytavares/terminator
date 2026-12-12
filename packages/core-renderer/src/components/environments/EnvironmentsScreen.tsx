import React, { useMemo, useState } from 'react'
import { ExternalLink, Square } from 'lucide-react'
import { Button, SegmentedControl, StatusDot, type StatusTone } from '@terminator/extension-ui'
import { useEnvironmentsStore } from '../../stores/environments.store'
import { useSettingsStore } from '../../stores/settings.store'
import { folderOfProject, useWorkspaceStore } from '../../stores/workspace.store'
import { currentSessionFacts, useSessionFacts } from '../session/useSessionFacts'
import { useNow } from '../session/useNow'
import { revealSession } from '../../terminal/navigate-to-session'
import { resumeSession } from '../../terminal/start-session'
import { openLinkExternally } from '../home/thread-actions'
import { ageLabel } from '../../home/desk-order'
import { ConfirmDialog } from '../ConfirmDialog'
import { StopEnvironmentButton } from './StopEnvironmentButton'
import {
  environmentRows,
  type EnvironmentRow,
  type EnvironmentSession,
  type EnvironmentSessionState,
} from './environment-rows'
import '../screen-chrome.css'
import './EnvironmentsScreen.css'
import { isRunningEnvironment } from '../../../../core-shared/src/schemas/environment.schema'

type View = 'running' | 'all'

interface Size {
  cpus: number
  memoryGb: number
}

/** Every environment, or only those not down, joined to its workspace and sessions. */
export function useEnvironmentRows(all: boolean): EnvironmentRow[] {
  const environments = useEnvironmentsStore((s) => s.environments)
  const facts = useSessionFacts()
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const projectsByWorkspaceId = useWorkspaceStore((s) => s.projectsByWorkspaceId)
  return useMemo(
    () =>
      environmentRows({
        environments,
        facts,
        folderOf: (projectId) => folderOfProject({ workspaces, projectsByWorkspaceId }, projectId),
        projects: [...projectsByWorkspaceId.values()].flat(),
        workspaces,
        all,
      }),
    [environments, facts, workspaces, projectsByWorkspaceId, all]
  )
}

export function EnvironmentsScreen(): React.JSX.Element {
  const [view, setView] = useState<View>('running')
  const rows = useEnvironmentRows(view === 'all')
  const settings = useSettingsStore((s) => s.globalSettings?.environments)
  const size = settings && { cpus: settings.cpus, memoryGb: settings.memoryGb }
  return (
    <div className="wall environments-screen">
      <EnvironmentsBar view={view} onView={setView} maxRunning={settings?.maxRunning} />
      {rows.length === 0 ? (
        <p className="environments-screen__empty">No environment is running.</p>
      ) : (
        <ul aria-label="Environments" className="environments-screen__list">
          {rows.map((row) => (
            <EnvironmentItem key={row.worktree} row={row} size={size} />
          ))}
        </ul>
      )}
    </div>
  )
}

interface BarProps {
  view: View
  onView: (view: View) => void
  maxRunning: number | undefined
}

function EnvironmentsBar({ view, onView, maxRunning }: BarProps): React.JSX.Element {
  const environments = useEnvironmentsStore((s) => s.environments)
  const running = environments.filter(isRunningEnvironment).length
  const listed = environments.filter((e) => e.state !== 'down').length
  return (
    <div className="wall__bar">
      <h2 className="wall__title">Environments</h2>
      <span className="wall__meta">{`${running} running of ${maxRunning ?? 0} allowed`}</span>
      <SegmentedControl
        label="Show"
        size="sm"
        value={view}
        onChange={onView}
        options={[
          { value: 'running', label: `Running ${listed}` },
          { value: 'all', label: `All ${environments.length}` },
        ]}
      />
      <StopAllButton />
    </div>
  )
}

/** Stops every environment after asking once. */
function StopAllButton(): React.JSX.Element {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button variant="danger" icon={Square} onClick={() => setAsking(true)}>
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

const STATE_WORDS: Record<EnvironmentRow['state'], string> = {
  up: 'Up',
  starting: 'Starting',
  stopping: 'Stopping',
  failed: 'Failed',
  down: 'Stopped',
}

function stateText(row: EnvironmentRow, now: number): string {
  if (row.state === 'up' && row.startedAt) return `Up ${ageLabel(row.startedAt, now)}`
  return STATE_WORDS[row.state]
}

function EnvironmentItem({ row, size }: { row: EnvironmentRow; size?: Size }) {
  const now = useNow()
  return (
    <li aria-label={row.branch} className="environments-screen__environment">
      <div className="environments-screen__row">
        <b>{row.branch}</b>
        {row.workspaceName && <WorkspaceChip name={row.workspaceName} color={row.workspaceColor} />}
        <span className={`environments-screen__state environments-screen__state--${row.state}`}>
          {stateText(row, now)}
        </span>
        {row.state === 'failed' && row.reason && (
          <span className="environments-screen__muted">{row.reason}</span>
        )}
        <EnvironmentFacts row={row} size={size} />
        <span className="environments-screen__spacer" />
        <Button
          icon={ExternalLink}
          onClick={() => useEnvironmentsStore.getState().openPanel(row.worktree)}
        >
          Panel
        </Button>
        {row.state !== 'down' && <StopEnvironmentButton worktree={row.worktree} />}
      </div>
      <EnvironmentSessions sessions={row.sessions} />
    </li>
  )
}

function WorkspaceChip({ name, color }: { name: string; color: string | null }) {
  // The workspace's own colour is data the operator picked, so it cannot be a token.
  const swatch = color ? { background: color } : undefined
  return (
    <span className="environments-screen__workspace">
      <i className="environments-screen__swatch" style={swatch} />
      {name}
    </span>
  )
}

function EnvironmentFacts({ row, size }: { row: EnvironmentRow; size?: Size }) {
  const { url, blocked } = row
  return (
    <>
      {url && (
        <a
          className="environments-screen__link"
          href={url}
          onClick={(event) => {
            event.preventDefault()
            openLinkExternally(url)
          }}
        >
          {url}
        </a>
      )}
      {blocked > 0 && <span className="environments-screen__blocked">{`${blocked} blocked`}</span>}
      {size && (
        <span className="environments-screen__muted">{`${size.cpus} CPU · ${size.memoryGb} GB`}</span>
      )}
    </>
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

function EnvironmentSessions({ sessions }: { sessions: EnvironmentSession[] }) {
  const noneOpen = sessions.every((s) => s.state === 'closed')
  return (
    <ul className="environments-screen__sessions">
      {sessions.map((session) => (
        <li key={session.sessionId}>
          <Button
            variant="ghost"
            size="sm"
            className="environments-screen__session"
            disabled={session.state === 'closed' && !session.resumable}
            onClick={() => openEnvironmentSession(session)}
          >
            <StatusDot tone={SESSION_TONE[session.state]} />
            {`${session.agent === 'claude' ? 'Claude' : 'Terminal'} · ${session.name}`}
            <span className="environments-screen__muted">{sessionWords(session)}</span>
          </Button>
        </li>
      ))}
      {noneOpen && (
        <li className="environments-screen__muted">No open session uses this environment.</li>
      )}
    </ul>
  )
}
