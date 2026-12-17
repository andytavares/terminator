import React, { useRef, useState } from 'react'
import { ArrowUp, Bug, Plus, Search } from 'lucide-react'
import type { Workspace, TerminalSession } from '../api/remote-client'
import { basename, terminalTitle } from '../terminal-title'
import { MobileAskSheet } from './MobileAskSheet'
import '../headline.css'

interface ContextMenuState {
  sessionId: string
  x: number
  y: number
}

interface Props {
  workspaces: Workspace[]
  terminals: TerminalSession[]
  onSelectTerminal: (t: { sessionId: string; cwd: string }) => void
  onCreateTerminal: (workspaceId: string, folderPath: string) => void
  onAssignWorkspace: (sessionId: string, workspaceId: string | null) => void
  onReportBug: () => void
  /** Answers the numbered question open in the terminal. */
  onAnswer: (sessionId: string, number: number) => void
}

interface TerminalButtonProps {
  t: TerminalSession
  label?: string
  showContextMenu?: boolean
  /** Returns true, and clears the flag, when a long press just opened the menu. */
  consumeLongPress: () => boolean
  onSelectTerminal: (t: { sessionId: string; cwd: string }) => void
  onContextMenu?: (e: React.MouseEvent) => void
  onTouchStart?: (e: React.TouchEvent) => void
  onTouchEnd?: () => void
  onTouchMove?: () => void
}

function TerminalButton({
  t,
  label,
  consumeLongPress,
  onSelectTerminal,
  onContextMenu,
  onTouchStart,
  onTouchEnd,
  onTouchMove,
}: TerminalButtonProps) {
  return (
    <button
      className="mobile-list__terminal"
      type="button"
      onClick={() => {
        if (consumeLongPress()) return
        onSelectTerminal({ sessionId: t.sessionId, cwd: t.cwd })
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onSelectTerminal({ sessionId: t.sessionId, cwd: t.cwd })
      }}
      onContextMenu={onContextMenu}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchMove={onTouchMove}
    >
      <TerminalText title={label ?? terminalTitle(t)} branch={t.branch} />
    </button>
  )
}

function TerminalText({ title, branch }: { title: string; branch?: string }) {
  return (
    <span className="mobile-list__terminal-text">
      <span className="mobile-list__terminal-label">{title}</span>
      {branch && <span className="mobile-list__terminal-branch">{branch}</span>}
    </span>
  )
}

const LONG_PRESS_MS = 500

type OpenMenu = (sessionId: string, x: number, y: number) => void

/** Touching a terminal for half a second opens its menu; lifting or moving first does not. */
function useLongPress(openMenu: OpenMenu) {
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressFired = useRef(false)

  const cancelLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current)
      longPressTimer.current = null
    }
  }
  const startLongPress = (e: React.TouchEvent, sessionId: string) => {
    cancelLongPress()
    longPressFired.current = false
    const touch = e.touches[0]
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true
      openMenu(sessionId, touch.clientX, touch.clientY)
    }, LONG_PRESS_MS)
  }
  const consumeLongPress = () => {
    const fired = longPressFired.current
    longPressFired.current = false
    return fired
  }
  return { start: startLongPress, cancel: cancelLongPress, consumeLongPress }
}

/** A terminal belongs to the workspace it was assigned to, or else to the folder it runs in. */
function belongsTo(ws: Workspace, t: TerminalSession): boolean {
  if (t.workspaceId === ws.id) return true
  return !t.workspaceId && (t.cwd === ws.folderPath || t.cwd.startsWith(ws.folderPath + '/'))
}

/** Each workspace with its terminals, and the terminals in none of them. */
function groupTerminals(workspaces: Workspace[], terminals: TerminalSession[]) {
  const groups = workspaces.map((ws) => ({
    ws,
    terminals: terminals.filter((t) => belongsTo(ws, t)),
  }))
  const assigned = new Set(groups.flatMap((group) => group.terminals.map((t) => t.sessionId)))
  return { groups, scratch: terminals.filter((t) => !assigned.has(t.sessionId)) }
}

/** True when the search is empty, or one of the texts contains it, ignoring case. */
function matchesSearch(search: string, texts: (string | undefined)[]): boolean {
  const wanted = search.trim().toLowerCase()
  return texts.some((text) => text?.toLowerCase().includes(wanted))
}

/** The groups and scratch terminals with only the terminals the search matches. A workspace's
 * name matches all of its terminals; a workspace left with none is dropped while searching. */
function searchTerminals(grouped: ReturnType<typeof groupTerminals>, search: string) {
  if (search.trim() === '') return grouped
  const groups = grouped.groups
    .map(({ ws, terminals }) => ({
      ws,
      terminals: terminals.filter((t) =>
        matchesSearch(search, [ws.name, terminalTitle(t), t.branch])
      ),
    }))
    .filter((group) => group.terminals.length > 0)
  const scratch = grouped.scratch.filter((t) => matchesSearch(search, [terminalTitle(t), t.branch]))
  return { groups, scratch }
}

type ListHandlers = Pick<Props, 'onSelectTerminal' | 'onCreateTerminal' | 'onAssignWorkspace'>

interface WorkspaceGroupsProps {
  groups: ReturnType<typeof groupTerminals>['groups']
  handlers: ListHandlers
  consumeLongPress: () => boolean
}

function WorkspaceGroups({ groups, handlers, consumeLongPress }: WorkspaceGroupsProps) {
  return (
    <>
      {groups.map((group) => (
        <WorkspaceGroup
          key={group.ws.id}
          {...group}
          {...handlers}
          consumeLongPress={consumeLongPress}
        />
      ))}
    </>
  )
}

export function MobileTerminalList({ terminals, onAnswer, onReportBug, ...rows }: Props) {
  const [search, setSearch] = useState('')
  return (
    <div className="mobile-list">
      <ListHeadline terminals={terminals} />
      <SearchField value={search} onChange={setSearch} />
      <OpenAsk grouped={groupTerminals(rows.workspaces, terminals)} onAnswer={onAnswer} />
      <TerminalRows {...rows} terminals={terminals} search={search} />
      <BottomBar
        workspaces={rows.workspaces}
        onCreateTerminal={rows.onCreateTerminal}
        onReportBug={onReportBug}
      />
    </div>
  )
}

type BottomBarProps = Pick<Props, 'workspaces' | 'onCreateTerminal' | 'onReportBug'>

/** The thumb's bar: back to the top, a new terminal in a workspace, and the bug report. */
function BottomBar({ workspaces, onCreateTerminal, onReportBug }: BottomBarProps) {
  const [picking, setPicking] = useState(false)
  return (
    <nav className="mobile-bar" aria-label="Phone">
      <button
        type="button"
        aria-label="Back to the top"
        onClick={(e) => e.currentTarget.closest('.mobile-list')?.scrollTo({ top: 0 })}
      >
        <ArrowUp size={20} aria-hidden />
      </button>
      <button type="button" aria-label="New terminal in…" onClick={() => setPicking(true)}>
        <Plus size={20} aria-hidden />
      </button>
      <button type="button" aria-label="Report a bug" onClick={onReportBug}>
        <Bug size={20} aria-hidden />
      </button>
      {picking && (
        <WorkspacePick
          workspaces={workspaces}
          onPick={(ws) => onCreateTerminal(ws.id, ws.folderPath)}
          onClose={() => setPicking(false)}
        />
      )}
    </nav>
  )
}

interface WorkspacePickProps {
  workspaces: Workspace[]
  onPick: (ws: Workspace) => void
  onClose: () => void
}

function WorkspacePick({ workspaces, onPick, onClose }: WorkspacePickProps) {
  return (
    <>
      <div className="mobile-context-menu-backdrop" onClick={onClose} />
      <div className="mobile-context-menu mobile-bar__pick">
        <p className="mobile-context-menu__label">New terminal in</p>
        {workspaces.map((ws) => (
          <MenuItem
            key={ws.id}
            label={ws.name}
            onSelect={() => {
              onPick(ws)
              onClose()
            }}
          />
        ))}
        {workspaces.length === 0 && (
          <span className="mobile-context-menu__empty">No workspaces</span>
        )}
      </div>
    </>
  )
}

interface TerminalRowsProps extends ListHandlers, Pick<Props, 'workspaces' | 'terminals'> {
  search: string
}

/** The terminals the search matches, by workspace and then scratch, with the menu that moves one. */
function TerminalRows({ workspaces, terminals, search, ...handlers }: TerminalRowsProps) {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const openTerminalMenu: OpenMenu = (sessionId, x, y) => setContextMenu({ sessionId, x, y })
  const longPress = useLongPress(openTerminalMenu)
  const { groups, scratch } = searchTerminals(groupTerminals(workspaces, terminals), search)
  return (
    <>
      <WorkspaceGroups
        groups={groups}
        handlers={handlers}
        consumeLongPress={longPress.consumeLongPress}
      />
      <ScratchTerminals
        terminals={scratch}
        longPress={longPress}
        onSelectTerminal={handlers.onSelectTerminal}
        openMenu={openTerminalMenu}
      />
      <MoveToWorkspaceMenu
        menu={contextMenu}
        workspaces={workspaces}
        onAssignWorkspace={handlers.onAssignWorkspace}
        onClose={() => setContextMenu(null)}
      />
    </>
  )
}

/** How many agents ask, or else how many terminals run, as a sentence. */
function headline(terminals: TerminalSession[]): string {
  const asking = terminals.filter((t) => t.choicePrompt).length
  if (asking === 1) return 'One agent needs you.'
  if (asking > 1) return `${asking} agents need you.`
  if (terminals.length === 1) return 'One terminal running.'
  return `${terminals.length === 0 ? 'No' : terminals.length} terminals running.`
}

function ListHeadline({ terminals }: { terminals: TerminalSession[] }) {
  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  return (
    <header className="mobile-list__header">
      <p className="mobile-list__date">{today}</p>
      <h1 className="mobile-list__headline remote-headline">{headline(terminals)}</h1>
    </header>
  )
}

function SearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="mobile-list__search">
      <Search size={16} aria-hidden />
      <input
        type="search"
        aria-label="Search terminals"
        placeholder="Search terminals"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

interface OpenAskProps extends Pick<Props, 'onAnswer'> {
  grouped: ReturnType<typeof groupTerminals>
}

/** The first terminal with an open question, as a sheet to answer it from; nothing when none asks. */
function OpenAsk({ grouped, onAnswer }: OpenAskProps) {
  const placed = [
    ...grouped.groups.flatMap(({ ws, terminals }) => terminals.map((t) => ({ t, ws: ws.name }))),
    ...grouped.scratch.map((t) => ({ t, ws: undefined })),
  ]
  const asking = placed.find(({ t }) => t.choicePrompt)
  if (!asking?.t.choicePrompt) return null
  const { t, ws } = asking
  const place = [ws, t.branch].filter(Boolean).join(' / ') || terminalTitle(t)
  return (
    <MobileAskSheet
      place={place}
      prompt={asking.t.choicePrompt}
      onAnswer={(number) => onAnswer(t.sessionId, number)}
    />
  )
}

interface WorkspaceGroupProps extends Pick<Props, 'onSelectTerminal' | 'onCreateTerminal'> {
  ws: Workspace
  terminals: TerminalSession[]
  consumeLongPress: () => boolean
}

function WorkspaceGroup({
  ws,
  terminals,
  consumeLongPress,
  onSelectTerminal,
  onCreateTerminal,
}: WorkspaceGroupProps) {
  return (
    <div className="mobile-list__workspace">
      <WorkspaceHeading name={ws.name} count={terminals.length} />
      {terminals.map((t) => (
        <TerminalButton
          key={t.sessionId}
          t={t}
          consumeLongPress={consumeLongPress}
          onSelectTerminal={onSelectTerminal}
        />
      ))}
      <button
        className="mobile-list__new-terminal-btn"
        type="button"
        onClick={() => onCreateTerminal(ws.id, ws.folderPath)}
      >
        <Plus size={14} aria-hidden />
        New Terminal
      </button>
    </div>
  )
}

function WorkspaceHeading({ name, count }: { name: string; count: number }) {
  return (
    <div className="mobile-list__workspace-heading">
      <p className="mobile-list__workspace-name">{name}</p>
      <span className="mobile-list__workspace-count">{count}</span>
    </div>
  )
}

interface ScratchTerminalsProps extends Pick<Props, 'onSelectTerminal'> {
  terminals: TerminalSession[]
  longPress: ReturnType<typeof useLongPress>
  openMenu: OpenMenu
}

/** Terminals in no workspace, which a right-click or a long press can move into one. */
function ScratchTerminals({
  terminals,
  longPress,
  onSelectTerminal,
  openMenu,
}: ScratchTerminalsProps) {
  return terminals.map((t, i) => (
    <TerminalButton
      key={t.sessionId}
      t={t}
      label={`Scratch ${i + 1} · ${basename(t.cwd)}`}
      showContextMenu
      consumeLongPress={longPress.consumeLongPress}
      onSelectTerminal={onSelectTerminal}
      onContextMenu={(e) => {
        e.preventDefault()
        openMenu(t.sessionId, e.clientX, e.clientY)
      }}
      onTouchStart={(e) => longPress.start(e, t.sessionId)}
      onTouchEnd={longPress.cancel}
      onTouchMove={longPress.cancel}
    />
  ))
}

interface MoveToWorkspaceMenuProps extends Pick<Props, 'workspaces' | 'onAssignWorkspace'> {
  menu: ContextMenuState | null
  onClose: () => void
}

function MoveToWorkspaceMenu({
  menu,
  workspaces,
  onAssignWorkspace,
  onClose,
}: MoveToWorkspaceMenuProps) {
  if (!menu) return null
  return (
    <>
      <div className="mobile-context-menu-backdrop" onClick={onClose} />
      <div className="mobile-context-menu" style={{ top: menu.y, left: menu.x }}>
        <p className="mobile-context-menu__label">Move to workspace</p>
        {workspaces.map((ws) => (
          <MenuItem
            key={ws.id}
            label={ws.name}
            onSelect={() => {
              onAssignWorkspace(menu.sessionId, ws.id)
              onClose()
            }}
          />
        ))}
        {workspaces.length === 0 && (
          <span className="mobile-context-menu__empty">No workspaces</span>
        )}
      </div>
    </>
  )
}

function MenuItem({ label, onSelect }: { label: string; onSelect: () => void }) {
  return (
    <button type="button" className="mobile-context-menu__item" onClick={onSelect}>
      {label}
    </button>
  )
}
