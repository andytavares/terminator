import React from 'react'
import { ChevronDown } from 'lucide-react'
import { Button, Checkbox, Kbd } from '@terminator/extension-ui'
import { describeRepeat } from '../../../../core-shared/src/recurrence'
import { SavedRunsLine } from './PromptPane'
import { Ring, Swatch, WorkspacePanel } from './WorkspacePicker'
import { WhenChoices, onceAt, runLabel, runTime, type WhenValue } from './WhenChoices'
import { isAgentRun } from './start-work'
import type { Launcher, LauncherView, SetupPanel } from './use-launcher'

/** What the When chip shows: Now, the one time, or the repeat in words. */
function whenValueOf(when: WhenValue): string {
  if (when.when === 'once') return runLabel(onceAt(when))
  if (when.when === 'repeat') return describeRepeat(when.rule, runTime(when))
  return 'Now'
}

interface ChipProps {
  panel: SetupPanel
  label: string
  /** The value in words, for the button's accessible name. */
  value: string
  open: boolean
  onToggle: (panel: SetupPanel) => void
  children: React.ReactNode
}

function SetupChip({
  panel,
  label,
  value,
  open,
  onToggle,
  children,
}: ChipProps): React.JSX.Element {
  return (
    <Button
      size="sm"
      aria-haspopup="true"
      aria-expanded={open}
      aria-label={`${label}: ${value}`}
      onClick={() => onToggle(panel)}
    >
      <span className="start-work__chip-label">{label}</span>
      {children}
      <ChevronDown aria-hidden="true" className="start-work__chip-chevron" />
    </Button>
  )
}

/** The keys that work in the current state, and no others. */
function KeyHints({ view }: { view: LauncherView }): React.JSX.Element {
  const choosing = !view.promptOnly && view.rows.length > 1
  const hints = [
    { show: view.query.includes('\n'), keys: ['⇧↵'], what: 'new line' },
    { show: choosing, keys: ['↑', '↓'], what: 'choose' },
    { show: true, keys: ['Tab'], what: 'type' },
    { show: true, keys: ['⌘R'], what: 'workspace' },
  ]
  return (
    <span className="start-work__keys">
      {hints
        .filter((hint) => hint.show)
        .map((hint) => (
          <span key={hint.what}>
            {hint.keys.map((key) => (
              <Kbd key={key}>{key}</Kbd>
            ))}{' '}
            {hint.what}
          </span>
        ))}
    </span>
  )
}

/** Workspace, Options and When with their current values; a chip opens its choices below the row. */
export function LauncherSetup({
  view,
  actions,
}: Pick<Launcher, 'view' | 'actions'>): React.JSX.Element {
  return (
    <>
      <div className="start-work__setup">
        <Chips {...{ view, actions }} />
        <KeyHints view={view} />
      </div>
      {view.panel !== null && (view.panel !== 'options' || optionValues(view).length > 0) && (
        <div className="start-work__panel">
          <PanelBody {...{ view, actions }} />
        </div>
      )}
    </>
  )
}

/** One workspace or several: a press turns Start work into the several-workspaces form and back. */
export function ReachChip({
  view,
  actions,
}: Pick<Launcher, 'view' | 'actions'>): React.JSX.Element {
  const value = view.mode === 'across' ? 'Several workspaces' : 'One workspace'
  return (
    <Button size="sm" aria-label={`Reach: ${value}`} onClick={() => actions.setMode('across')}>
      <span className="start-work__chip-label">Reach</span>
      {value}
    </Button>
  )
}

/** What the Options chip holds right now: the agent to pick and where the work happens. */
function optionValues(view: LauncherView): string[] {
  const agent = showsAgentSelect(view) ? [view.agentName] : []
  const where = showsWorktree(view)
    ? [view.useRepoFolder ? 'Workspace folder' : 'New worktree']
    : []
  return [...agent, ...where]
}

const showsAgentSelect = (view: LauncherView): boolean =>
  view.choices.agents.length >= 2 && view.runAs === 'agent'

const showsWorktree = (view: LauncherView): boolean =>
  view.isPrompt && isAgentRun(view.runAs) && !view.global

function Chips({ view, actions }: Pick<Launcher, 'view' | 'actions'>): React.JSX.Element {
  const options = optionValues(view).join(', ')
  const workspaceName = view.global ? 'No workspace' : (view.repo?.name ?? 'none')
  const chip = (name: SetupPanel): Pick<ChipProps, 'panel' | 'open' | 'onToggle'> => ({
    panel: name,
    open: view.panel === name,
    onToggle: actions.togglePanel,
  })
  return (
    <>
      <SetupChip {...chip('workspace')} label="Workspace" value={workspaceName}>
        {view.global ? <Ring /> : view.repo !== null && <Swatch color={view.repo.color} />}
        {workspaceName}
      </SetupChip>
      {options !== '' && (
        <SetupChip {...chip('options')} label="Options" value={options}>
          {options}
        </SetupChip>
      )}
      {view.isPrompt && (
        <SetupChip {...chip('when')} label="When" value={whenValueOf(view.when)}>
          {whenValueOf(view.when)}
        </SetupChip>
      )}
      {view.mode === 'start' && <ReachChip {...{ view, actions }} />}
    </>
  )
}

function PanelBody({ view, actions }: Pick<Launcher, 'view' | 'actions'>): React.JSX.Element {
  if (view.panel === 'workspace')
    return (
      <WorkspacePanel
        current={view.repo}
        global={view.global}
        offerGlobal={view.offerGlobal}
        onPick={actions.pickRepo}
      />
    )
  if (view.panel === 'options') return <OptionsPanel {...{ view, actions }} />
  return (
    <>
      <WhenChoices value={view.when} onChange={actions.setWhen} />
      <SavedRunsLine when={view.when} />
    </>
  )
}

function OptionsPanel({ view, actions }: Pick<Launcher, 'view' | 'actions'>): React.JSX.Element {
  return (
    <>
      <AgentSelect {...{ view, actions }} />
      {showsWorktree(view) && (
        <div className="start-work__inline">
          <Checkbox
            checked={!view.useRepoFolder}
            label="Work in a new worktree"
            onChange={(checked) => actions.setUseRepoFolder(!checked)}
          />
          Work in a new worktree, so the workspace folder stays as it is
        </div>
      )}
    </>
  )
}

function AgentSelect({
  view,
  actions,
}: Pick<Launcher, 'view' | 'actions'>): React.JSX.Element | null {
  const { agents, defaultId } = view.choices
  if (!showsAgentSelect(view)) return null
  return (
    <label className="start-work__agent">
      Agent
      <select
        value={view.agentId ?? defaultId}
        onChange={(e) => actions.setAgentId(e.target.value)}
      >
        {agents.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {agent.label}
          </option>
        ))}
      </select>
    </label>
  )
}
