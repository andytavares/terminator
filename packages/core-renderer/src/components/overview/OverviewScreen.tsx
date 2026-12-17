import { useShallow } from 'zustand/react/shallow'
import React, { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { SegmentedControl } from '@terminator/extension-ui'
import { WallTile } from './WallTile'
import { useWorkThreads } from '../home/useWorkThreads'
import { useIssueTitles, useSessionFacts } from '../session/useSessionFacts'
import { useMetricsStore } from '../../stores/metrics.store'
import { useExtensionRegistry } from '../../extensions/registry'
import { NewSessionMenu } from '../session/NewSessionMenu'
import { startScratchSession, startSessionInBranch } from '../../terminal/start-session'
import { answersFor } from '../session/answers'
import { SessionLinkDialog } from '../session/SessionLinkDialog'
import { useNow } from '../session/useNow'
import { matchesFilter } from '../../sidebar/session-filter'
import {
  placeWall,
  plural,
  wallHeadline,
  type WallTask,
  type WallTaskBand,
} from '../../sidebar/wall-order'
import {
  loadWallPrefs,
  saveWallPrefs,
  type TileSize,
  type WallPrefs,
  type WallThenBy,
} from '../../sidebar/wall-prefs'
import type { SessionFacts } from '../../sidebar/session-facts'
import { SESSION_ACTIONS } from '../session/session-actions'
import { TopBarActions } from '../../shell/top-bar-slots'
import type { ProcessMetrics } from '../../../../core-shared/src/types/index'
import '../screen-chrome.css'
import './OverviewScreen.css'

const SIZES: Array<{ value: TileSize; label: string; short: string }> = [
  { value: 's', label: 'Small', short: 'S' },
  { value: 'm', label: 'Medium', short: 'M' },
  { value: 'l', label: 'Large', short: 'L' },
]

const THEN_BY: Array<{ value: WallThenBy; label: string }> = [
  { value: 'state', label: 'State' },
  { value: 'workspace-project', label: 'Workspace and branch' },
  { value: 'recent', label: 'Recently opened' },
  { value: 'task', label: 'Task' },
]

/**
 * The Wall: every open terminal as a tile large enough to read.
 *
 * Sessions that need the operator are pinned double-width first. Every
 * tile, and both band headings, are direct children of one grid and are placed
 * by CSS `order` — see placeWall for why a tile must never be re-parented.
 */
export function OverviewScreen(): React.JSX.Element {
  const [prefs, update] = useWallPrefs()
  const [text, setText] = useState('')
  const [linking, setLinking] = useState<SessionFacts | null>(null)
  const { open, shown } = useWallSessions(text)
  const processes = useWallMetrics(open)
  const tasks = useWallTasks()

  return (
    <section className="wall" aria-label="Wall">
      <WallBar
        headline={wallHeadline(open, tasks)}
        prefs={prefs}
        update={update}
        text={text}
        setText={setText}
      />
      <WallBody
        open={open}
        shown={shown}
        clearText={() => setText('')}
        grid={{ prefs, processes, tasks, onLink: setLinking }}
      />
      {linking !== null && <SessionLinkDialog facts={linking} onClose={() => setLinking(null)} />}
    </section>
  )
}

interface WallBodyProps {
  open: SessionFacts[]
  shown: SessionFacts[]
  clearText: () => void
  grid: Omit<WallGridProps, 'shown'>
}

/** The tiles, or why there are none and the way out. */
function WallBody({ open, shown, clearText, grid }: WallBodyProps): React.JSX.Element {
  return (
    <div className="wall__body">
      {open.length === 0 ? (
        <WallEmpty
          message="No terminals are open"
          action="Go to terminals"
          onAction={() => useExtensionRegistry.getState().setActiveGlobalTab(null)}
        />
      ) : shown.length === 0 ? (
        <WallEmpty message="No sessions match" action="Clear filters" onAction={clearText} />
      ) : (
        <WallGrid shown={shown} {...grid} />
      )}
    </div>
  )
}

/** The open sessions, and those of them the filter text matches. */
function useWallSessions(text: string) {
  const facts = useSessionFacts()
  const titles = useIssueTitles()
  const open = useMemo(() => facts.filter((f) => !f.isClosed), [facts])
  const shown = useMemo(
    () => open.filter((f) => matchesFilter(f, text, titles)),
    [open, text, titles]
  )
  return { open, shown }
}

/** The wall's arrangement, saved as it changes. */
function useWallPrefs(): [WallPrefs, (patch: Partial<WallPrefs>) => void] {
  const [prefs, setPrefs] = useState<WallPrefs>(loadWallPrefs)
  function updatePrefs(patch: Partial<WallPrefs>): void {
    setPrefs((current) => {
      const next = { ...current, ...patch }
      saveWallPrefs(next)
      return next
    })
  }
  return [prefs, updatePrefs]
}

/** Polls the process load of the open sessions while the wall is up. */
function useWallMetrics(open: SessionFacts[]) {
  const { processesBySessionId, startPolling, stopPolling } = useMetricsStore(
    useShallow((s) => ({
      processesBySessionId: s.processesBySessionId,
      startPolling: s.startPolling,
      stopPolling: s.stopPolling,
    }))
  )
  const sessionIdsKey = open.map((f) => f.sessionId).join(',')
  useEffect(() => {
    if (sessionIdsKey === '') {
      startPolling([])
      return stopPolling
    }
    let cancelled = false
    window.electronAPI.metrics
      .getPids(sessionIdsKey.split(','))
      .then((result) => {
        if (!cancelled) startPolling('data' in result ? result.data : [])
      })
      .catch(() => {
        if (!cancelled) startPolling([])
      })
    return () => {
      cancelled = true
      stopPolling()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionIdsKey])
  return processesBySessionId
}

interface WallBarProps {
  headline: string
  prefs: WallPrefs
  update: (patch: Partial<WallPrefs>) => void
  text: string
  setText: (text: string) => void
}

/** The headline and the filter; New terminal and the arrangement go to the top bar. */
function WallBar({ headline, prefs, update, text, setText }: WallBarProps): React.JSX.Element {
  return (
    <div className="wall__bar">
      <h2 className="wall__title">{headline}</h2>
      <TopBarActions>
        <WallArrangement prefs={prefs} update={update} />
        <NewSessionMenu
          onStartInBranch={(projectId) => void startSessionInBranch(projectId)}
          onStartScratch={() => void startScratchSession()}
        />
      </TopBarActions>
      <label className="wall__search">
        <Search aria-hidden="true" />
        <input
          type="search"
          aria-label="Filter sessions"
          placeholder="Filter sessions"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
    </div>
  )
}

/** Tile size, pinning what needs you, and what orders the rest. */
function WallArrangement({ prefs, update }: Pick<WallBarProps, 'prefs' | 'update'>) {
  return (
    <>
      <SizeChoices prefs={prefs} update={update} />
      <button
        type="button"
        role="switch"
        aria-checked={prefs.pinNeeds}
        className="wall__toggle"
        onClick={() => update({ pinNeeds: !prefs.pinNeeds })}
      >
        Pin sessions that need you
      </button>
      <ThenBySelect prefs={prefs} update={update} />
    </>
  )
}

function SizeChoices({ prefs, update }: Pick<WallBarProps, 'prefs' | 'update'>): React.JSX.Element {
  return (
    <SegmentedControl
      label="Tile size"
      size="sm"
      value={prefs.size}
      onChange={(size) => update({ size })}
      options={SIZES.map((size) => ({
        value: size.value,
        label: size.short,
        accessibleName: size.label,
      }))}
    />
  )
}

function ThenBySelect({
  prefs,
  update,
}: Pick<WallBarProps, 'prefs' | 'update'>): React.JSX.Element {
  return (
    <label className="wall__select">
      <span>Then by</span>
      <select
        aria-label="Then by"
        value={prefs.thenBy}
        onChange={(e) => update({ thenBy: e.target.value as WallThenBy })}
      >
        {THEN_BY.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

interface WallEmptyProps {
  message: string
  action: string
  onAction: () => void
}

function WallEmpty({ message, action, onAction }: WallEmptyProps): React.JSX.Element {
  return (
    <div className="wall__empty">
      <p>{message}</p>
      <button type="button" className="wall__empty-action" onClick={onAction}>
        {action}
      </button>
    </div>
  )
}

interface WallGridProps {
  shown: SessionFacts[]
  prefs: WallPrefs
  processes: Map<string, ProcessMetrics>
  tasks: Map<string, WallTask>
  onLink: (facts: SessionFacts) => void
}

/** The stored task each open session's branch belongs to, by session id. */
function useWallTasks(): Map<string, WallTask> {
  const { threads } = useWorkThreads()
  return useMemo(
    () =>
      new Map(
        threads
          .filter((t) => t.taskId !== null && !t.archived)
          .flatMap((t) => t.sessions.map((s) => [s.sessionId, { id: t.taskId!, title: t.title }]))
      ),
    [threads]
  )
}

/** A task's name over its tiles, with how many repos and terminals they span. */
function TaskBandHeading({ band }: { band: WallTaskBand }): React.JSX.Element {
  return (
    <h3 className="wall__band wall__band--task" style={{ order: band.order }}>
      {band.title}
      <span className="wall__band-meta">
        {plural(band.repoCount, 'workspace')} · {plural(band.terminalCount, 'terminal')}
      </span>
    </h3>
  )
}

/** The band headings and every tile, as siblings in one grid. */
function WallGrid({ shown, prefs, processes, tasks, onLink }: WallGridProps): React.JSX.Element {
  const wall = useMemo(() => placeWall(shown, prefs, tasks), [shown, prefs, tasks])
  const factsById = new Map(shown.map((f) => [f.sessionId, f]))
  const now = useNow()
  return (
    <div className="wall__grid" role="group" aria-label="Terminals" data-size={prefs.size}>
      <BandHeadings
        needsCount={wall.needsCount}
        hasRest={wall.placements.length > wall.needsCount}
      />
      {wall.taskBands.map((band) => (
        <TaskBandHeading key={band.order} band={band} />
      ))}
      {wall.placements.map((placement) => (
        <WallTile
          key={placement.sessionId}
          facts={factsById.get(placement.sessionId)!}
          placement={placement}
          taskTitle={tasks.get(placement.sessionId)?.title ?? null}
          metrics={processes.get(placement.sessionId) ?? null}
          now={now}
          onLink={onLink}
          answers={answersFor(factsById.get(placement.sessionId)!)}
          {...SESSION_ACTIONS}
        />
      ))}
    </div>
  )
}

/** "Needs you" over the pinned tiles and "Everything else" after them, when both exist. */
function BandHeadings({ needsCount, hasRest }: { needsCount: number; hasRest: boolean }) {
  if (needsCount === 0) return null
  return (
    <>
      <h3 className="wall__band" style={{ order: 0 }}>
        Needs you
      </h3>
      {hasRest && (
        <h3 className="wall__band" style={{ order: needsCount + 1 }}>
          Everything else
        </h3>
      )}
    </>
  )
}
