import React, { useState } from 'react'
import { AppWindow, Link, Link2, MessageSquare, Unlink, X } from 'lucide-react'
import { useBreakoutStore } from '../../stores/breakout.store'
import { useSessionStore } from '../../stores/session.store'
import { StateChip } from '../session/StateChip'
import type { BranchTerminal } from '../../sidebar/branch-rows'
import { ContextMenu, type ContextMenuItem } from '../ContextMenu'
import { SESSION_DRAG_TYPE } from '../agent/session-drag'
import { activateOnKey, afterClosing, clickOnly } from './row-events'
import './TerminalRow.css'

export interface TerminalRowProps {
  terminal: BranchTerminal
  /** True for a pane split off a root terminal — indented one step further. */
  nested?: boolean
  selected: boolean
  onSelect: () => void
  onClose: () => void
  /**
   * Opens the link dialog for this terminal's own session — absent when
   * nothing links it. Present in both directions: linking a fresh one and
   * changing an existing one open the same dialog.
   */
  onLinkIssue?: () => void
  /** Removes this session's own link, handing it back to its branch's. */
  onRemoveLink?: () => void
}

/**
 * The row's own session link, else null — an inherited branch link is drawn
 * one line up already and is not this row's to repeat.
 */
function ownKey(terminal: BranchTerminal): string | null {
  return terminal.workItem?.source === 'session' ? terminal.workItem.ref.key : null
}

/**
 * One terminal under a branch, or one pane under a terminal.
 *
 * The sidebar stopped at the branch and reported a count, so a terminal — and
 * especially a split pane — existed on screen and nowhere else: no name, no
 * state, no way to reach it, and no way to close it but a shortcut. This is
 * the row that says what is there.
 *
 * It borrows the branch row's anatomy on purpose: the same status gutter in
 * the same column, so scanning for what needs you is still one column top to
 * bottom rather than a search across three kinds of row.
 */
export function TerminalRow(props: TerminalRowProps): React.JSX.Element {
  const { terminal, nested = false, selected, onSelect, onClose, onLinkIssue } = props
  const { menu, closeMenu, openMenu } = useLinkMenu(onLinkIssue !== undefined)
  const key = ownKey(terminal)
  const drag = useSessionDrag(terminal.sessionId)

  return (
    <div
      className={terminalRowClass({ nested, selected, dragging: drag.dragging })}
      role="button"
      tabIndex={0}
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
      onKeyDown={activateOnKey(onSelect)}
      onContextMenu={openMenu}
      {...drag.props}
    >
      <TerminalRowContent terminal={terminal} linkKey={key} onClose={onClose} />
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={linkItems(props, key, closeMenu)}
          onDismiss={closeMenu}
          title={terminal.title}
        />
      )}
    </div>
  )
}

/** Puts this row's session on the drag, for an agent tab to attach. */
function terminalRowClass(flags: {
  nested: boolean
  selected: boolean
  dragging: boolean
}): string {
  const { nested, selected, dragging } = flags
  const classes = [
    'terminal-row',
    nested && 'terminal-row--nested',
    selected && 'terminal-row--selected',
  ]
  return [...classes, dragging && 'terminal-row--dragging'].filter(Boolean).join(' ')
}

/** The row's drag: it carries its session to an agent tab and fades while it is held. */
function useSessionDrag(sessionId: string) {
  const [dragging, setDragging] = useState(false)
  const props = {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      carrySession(e, sessionId)
      setDragging(true)
    },
    onDragEnd: () => setDragging(false),
  }
  return { dragging, props }
}

function carrySession(e: React.DragEvent, sessionId: string): void {
  e.dataTransfer.setData(SESSION_DRAG_TYPE, sessionId)
  e.dataTransfer.effectAllowed = 'copy'
}

/** Where the link menu is open, if it is; no menu at all when nothing can link. */
function useLinkMenu(canLink: boolean) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const openLinkMenu = (e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY })
  }
  return { menu, closeMenu: () => setMenu(null), openMenu: canLink ? openLinkMenu : undefined }
}

/** Link ticket… for a session with no link of its own, else change or remove that link. Each
 * closes the menu first. */
function linkItems(
  { onLinkIssue, onRemoveLink }: TerminalRowProps,
  key: string | null,
  closeMenu: () => void
): ContextMenuItem[] {
  const run = (fn?: () => void) => afterClosing(closeMenu, () => fn?.())
  if (key === null) return [{ label: 'Link ticket…', icon: Link, onSelect: run(onLinkIssue) }]
  return [
    { label: 'Change linked ticket…', icon: Link2, onSelect: run(onLinkIssue) },
    { label: 'Remove session link', icon: Unlink, danger: true, onSelect: run(onRemoveLink) },
  ]
}

interface ContentProps {
  terminal: BranchTerminal
  linkKey: string | null
  onClose: () => void
}

/** The terminal's state, a window icon when it lives in a window of its own, or a chat icon for an
 * agent tab, whose state is drawn in words at the end of the row instead. */
function TerminalGutter(props: { terminal: BranchTerminal; isAgent: boolean }): React.JSX.Element {
  const { terminal, isAgent } = props
  const isBrokenOut = useBreakoutStore((s) => s.windows.has(terminal.sessionId))
  if (isBrokenOut) {
    return (
      <span className="terminal-row__gutter">
        <span className="terminal-row__window" title="In its own window">
          <AppWindow aria-hidden="true" />
        </span>
      </span>
    )
  }
  return (
    <span className="terminal-row__gutter">
      {isAgent ? (
        <MessageSquare className="terminal-row__agent" aria-hidden="true" />
      ) : (
        <StateChip state={terminal.state} compact />
      )}
    </span>
  )
}

/** State, name, own link key, unseen bells, and the close button. */
function TerminalRowContent({ terminal, linkKey, onClose }: ContentProps): React.JSX.Element {
  const isAgent = useSessionStore((s) => s.sessions.get(terminal.sessionId)?.surface === 'agent')
  return (
    <>
      <TerminalGutter terminal={terminal} isAgent={isAgent} />
      <span className="terminal-row__name" title={terminal.title}>
        {terminal.title}
      </span>
      {linkKey !== null && <span className="terminal-row__key">{linkKey}</span>}
      {isAgent && (
        <span className="terminal-row__state">
          <StateChip state={terminal.state} />
        </span>
      )}
      <UnseenBells count={terminal.bellCount} />
      <button
        type="button"
        className="terminal-row__close"
        aria-label={`Close ${terminal.title}`}
        title="Close terminal"
        onClick={clickOnly(onClose)}
      >
        <X aria-hidden="true" />
      </button>
    </>
  )
}

function UnseenBells({ count }: { count: number }): React.JSX.Element | null {
  if (count === 0) return null
  return (
    <span className="terminal-row__bell" aria-label={`${count} unseen`}>
      {count}
    </span>
  )
}
