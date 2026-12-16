import React from 'react'
import { Bot, GitBranch, Layers, SquareTerminal, Ticket } from 'lucide-react'
import { Button, Chip } from '@terminator/extension-ui'
import { useSettingsPanel } from '../../stores/settings-panel.store'
import { useIntegrationsStore } from '../../stores/integrations.store'
import type { Launcher } from './use-launcher'
import type { IssueSummary } from '../../../../core-shared/src/types/index'
import type { LauncherMode, LauncherRow } from './start-work-model'

/** The one list under the field: the typed prompt, then your tickets, then branches. */
export function LauncherList({ view, actions, selectedIndex }: Launcher): React.JSX.Element {
  const typed = view.query.trim() !== ''
  const branchCount = view.rows.filter((row) => row.kind === 'branch').length
  const select = actions.select
  return (
    <div className="start-work__list" role="listbox" aria-label="Choices">
      {typed && <PromptGroup text={view.query.trim()} {...{ selectedIndex, select }} />}
      <Tickets {...{ view, selectedIndex, select, start: typed ? 1 : 0 }} />
      <Branches {...{ view, selectedIndex, select }} start={view.rows.length - branchCount} />
    </div>
  )
}

interface GroupProps {
  selectedIndex: number
  select: (index: number) => void
}

function PromptGroup({ text, selectedIndex, select }: GroupProps & { text: string }) {
  return (
    <>
      <h3 className="start-work__group">Prompt</h3>
      <Row selected={selectedIndex === 0} onSelect={() => select(0)} icon={<Bot />}>
        <b>Start an agent with what you typed</b>
        <small>"{text}"</small>
      </Row>
    </>
  )
}

function Branches({
  view,
  selectedIndex,
  select,
  start,
}: GroupProps & { view: Launcher['view']; start: number }) {
  const branchRows = view.rows.filter((row) => row.kind === 'branch')
  if (branchRows.length === 0) return null
  return (
    <>
      <h3 className="start-work__group">{`Branches in ${view.repo?.name ?? ''}`}</h3>
      {branchRows.map((row, i) => (
        <BranchRow
          key={row.kind === 'branch' ? row.name : i}
          row={row}
          selected={selectedIndex === start + i}
          onSelect={() => select(start + i)}
        />
      ))}
    </>
  )
}

interface RowProps {
  selected: boolean
  onSelect: () => void
  icon: React.ReactNode
  children: React.ReactNode
  tag?: React.ReactNode
}

function Row({ selected, onSelect, icon, children, tag }: RowProps): React.JSX.Element {
  return (
    <div role="option" aria-selected={selected} className="start-work__row" onClick={onSelect}>
      {icon}
      <div className="start-work__row-text">{children}</div>
      {tag ?? <span />}
    </div>
  )
}

function BranchRow({
  row,
  selected,
  onSelect,
}: Pick<RowProps, 'selected' | 'onSelect'> & { row: LauncherRow }) {
  if (row.kind !== 'branch') return null
  return (
    <Row
      {...{ selected, onSelect }}
      icon={<GitBranch />}
      tag={<Chip>{row.hasWorktree ? 'Worktree' : 'Existing branch'}</Chip>}
    >
      <span className="start-work__key">{row.name}</span>
    </Row>
  )
}

interface TicketsProps extends GroupProps {
  view: Launcher['view']
  start: number
}

function Tickets({ view, selectedIndex, select, start }: TicketsProps): React.JSX.Element {
  const connected = useIntegrationsStore((s) => s.connections.some((c) => c.connected))
  if (view.groups.length === 0) {
    const none = view.issues.length === 0 && !view.ticketsLoading
    return none ? <NoTickets connected={connected} /> : <></>
  }
  let at = start
  return (
    <>
      <h3 className="start-work__group">Your tickets</h3>
      {view.groups.map((group) => (
        <React.Fragment key={group.label}>
          <h4 className="start-work__subgroup">{group.label}</h4>
          {group.issues.map((issue) => {
            const index = at++
            return (
              <TicketOption
                key={issue.id}
                issue={issue}
                selected={index === selectedIndex}
                onSelect={() => select(index)}
              />
            )
          })}
        </React.Fragment>
      ))}
    </>
  )
}

function TicketOption({
  issue,
  ...rest
}: Pick<RowProps, 'selected' | 'onSelect'> & { issue: IssueSummary }) {
  return (
    <Row {...rest} icon={<Ticket />} tag={<Chip>{issue.state.name}</Chip>}>
      <span className="start-work__key" data-testid="start-work-key">
        {issue.key}
      </span>
      <span>{issue.title}</span>
    </Row>
  )
}

/** One muted row, never the headline: tickets come later, the prompt works now. */
function NoTickets({ connected }: { connected: boolean }): React.JSX.Element {
  if (connected) return <p className="start-work__hint">No tickets are assigned to you.</p>
  return (
    <div className="start-work__hint start-work__no-tracker">
      <Ticket aria-hidden="true" />
      <span>Your tickets show here once a tracker is connected.</span>
      <Button size="sm" variant="ghost" onClick={() => useSettingsPanel.getState().open()}>
        Connect in Settings
      </Button>
    </div>
  )
}

interface OrOpenProps {
  mode: LauncherMode
  workspaceName: string | null
  onMode: (mode: LauncherMode) => void
}

/** Terminals and the several-workspaces start, which are not a prompt, ticket or branch. */
export function OrOpen({ mode, workspaceName, onMode }: OrOpenProps): React.JSX.Element {
  const choices: Array<{ mode: LauncherMode; label: string; icon: typeof Layers }> = [
    {
      mode: 'terminal',
      label: `Terminal in ${workspaceName ?? 'a workspace'}`,
      icon: SquareTerminal,
    },
    { mode: 'scratch', label: 'Scratch terminal', icon: SquareTerminal },
    { mode: 'across', label: 'Same task in several workspaces', icon: Layers },
  ]
  return (
    <div className="start-work__alt">
      <span>Or open</span>
      {choices.map((choice) => (
        <Button
          key={choice.mode}
          size="sm"
          icon={choice.icon}
          aria-pressed={mode === choice.mode}
          onClick={() => onMode(choice.mode)}
        >
          {choice.label}
        </Button>
      ))}
    </div>
  )
}
