import React, { useEffect, useState } from 'react'
import { Box, CircleAlert, Shield } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import { environmentForWorktree, useEnvironmentsStore } from '../../stores/environments.store'
import { useSettingsPanel } from '../../stores/settings-panel.store'
import { useSessionStore } from '../../stores/session.store'
import { useExtensionRegistry } from '../../extensions/registry'
import { openLinkExternally } from '../home/thread-actions'
import { environmentLineOf } from './environment-line'
import type {
  Environment,
  EnvironmentReadiness,
} from '../../../../core-shared/src/schemas/environment.schema'
import './AgentEnvironmentLine.css'

/** The dot's colour; the words beside it always say the same thing. */
type Tone = 'up' | 'starting' | 'failed' | 'idle'

interface LineAction {
  label: string
  run: () => void
}

/** The environment line above an agent tab's composer: what runs in its worktree, or why nothing does. */
export function AgentEnvironmentLine({
  worktree,
  onSetUp,
}: {
  worktree: string | null
  onSetUp: () => void
}): React.JSX.Element | null {
  const env = useEnvironmentsStore((s) => environmentForWorktree(s.environments, worktree))
  if (worktree === null) return null
  if (env && env.state !== 'down') return <RunningLine env={env} />
  return <IdleLine worktree={worktree} onSetUp={onSetUp} />
}

function LineShell({
  tone,
  title,
  action,
  children,
}: {
  tone: Tone
  title: string
  action: LineAction | null
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className={`agent-env-line agent-env-line--${tone}`}>
      <Box aria-hidden="true" className="agent-env-line__icon" />
      <span aria-hidden="true" className="agent-env-line__dot" />
      <b className="agent-env-line__title">{title}</b>
      {children}
      {action && (
        <Button size="sm" className="agent-env-line__go" onClick={action.run}>
          {action.label}
        </Button>
      )}
    </div>
  )
}

function toneOf(env: Environment): Tone {
  if (env.state === 'up' || env.state === 'starting' || env.state === 'failed') return env.state
  return 'idle'
}

function RunningLine({ env }: { env: Environment }): React.JSX.Element | null {
  const line = environmentLineOf(env)
  if (line === null) return null
  const failed = env.state === 'failed'
  const openPanel = () => useEnvironmentsStore.getState().openPanel(env.worktree)
  return (
    <LineShell
      tone={toneOf(env)}
      title={failed ? 'Environment failed' : line.text}
      action={{ label: env.state === 'up' ? 'Open panel' : 'Show log', run: openPanel }}
    >
      {line.url && <EnvironmentLink url={line.url} />}
      {line.blocked > 0 && (
        <span className="agent-env-line__warning">
          <Shield aria-hidden="true" />
          {line.blocked} blocked
        </span>
      )}
      {line.proxyOnly && (
        <span className="agent-env-line__warning">
          <CircleAlert aria-hidden="true" />
          Egress is proxy-only
        </span>
      )}
      {failed && env.reason && <span className="agent-env-line__why">{env.reason}</span>}
    </LineShell>
  )
}

function EnvironmentLink({ url }: { url: string }): React.JSX.Element {
  return (
    <a
      href={url}
      className="agent-env-line__url"
      onClick={(event) => {
        event.preventDefault()
        openLinkExternally(url)
      }}
    >
      {url}
    </a>
  )
}

/** How many agent turns run now; it changes as a turn ends, after which the spec may exist. */
const useRunningTurns = (): number =>
  useSessionStore((s) => [...s.sessions.values()].filter((session) => session.agentTurn).length)

function useReadiness(worktree: string) {
  const [readiness, setReadiness] = useState<EnvironmentReadiness | null>(null)
  const runningTurns = useRunningTurns()
  useEffect(() => {
    let current = true
    void window.electronAPI.environments.readiness({ worktree }).then((result) => {
      if (current && 'data' in result) setReadiness(result.data)
    })
    return () => {
      current = false
    }
  }, [worktree, runningTurns])
  return [readiness, setReadiness] as const
}

function IdleLine({
  worktree,
  onSetUp,
}: {
  worktree: string
  onSetUp: () => void
}): React.JSX.Element | null {
  const [readiness, setReadiness] = useReadiness(worktree)
  const [starting, setStarting] = useState(false)
  const start = async () => {
    setStarting(true)
    const result = await window.electronAPI.environments.up({ worktree })
    if ('error' in result) {
      setStarting(false)
      setReadiness({ state: 'unavailable', reason: result.message })
    }
  }
  if (starting) return <StartingLine worktree={worktree} />
  if (readiness === null) return null
  const words = IDLE_WORDS[readiness.state]
  const why = words.why ?? readiness.reason
  const action = idleActionOf(readiness.state, { start: () => void start(), setUp: onSetUp })
  return (
    <LineShell tone="idle" title={words.title} action={action}>
      {why && <span className="agent-env-line__why">{why}</span>}
    </LineShell>
  )
}

/** Shown from the press of Start environment until the store reports the environment. */
function StartingLine({ worktree }: { worktree: string }): React.JSX.Element {
  const openPanel = () => useEnvironmentsStore.getState().openPanel(worktree)
  return (
    <LineShell
      tone="starting"
      title="Environment starting"
      action={{ label: 'Show log', run: openPanel }}
    />
  )
}

/** A state with no `why` here shows the reason readiness gave. */
const IDLE_WORDS: Record<EnvironmentReadiness['state'], { title: string; why?: string }> = {
  ready: { title: 'No environment running', why: '.devcontainer/devcontainer.json found' },
  full: { title: 'No environment running' },
  off: { title: 'Environments are off', why: 'Turn them on in Settings, under Terminal' },
  'no-spec': {
    title: 'No environment for this worktree',
    why: 'No .devcontainer/devcontainer.json',
  },
  unavailable: { title: 'No environment running' },
}

function openEnvironmentsTab(): void {
  useExtensionRegistry.getState().setActiveGlobalTab('core.environments')
}

function openTerminalSettings(): void {
  useSettingsPanel.getState().open('terminal')
}

function idleActionOf(
  state: EnvironmentReadiness['state'],
  run: { start: () => void; setUp: () => void }
): LineAction | null {
  switch (state) {
    case 'ready':
      return { label: 'Start environment', run: run.start }
    case 'full':
      return { label: 'Open Environments', run: openEnvironmentsTab }
    case 'off':
      return { label: 'Open Settings', run: openTerminalSettings }
    case 'no-spec':
      return { label: 'Set up an environment', run: run.setUp }
    case 'unavailable':
      return null
  }
}
