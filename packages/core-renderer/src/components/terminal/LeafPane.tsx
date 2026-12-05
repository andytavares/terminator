import React, { useRef, useCallback } from 'react'
import { X } from 'lucide-react'
import { useSessionStore } from '../../stores/session.store'
import { recordUse } from '../../usage/record'
import './LeafPane.css'
import { droppedPaths } from './dropped-paths'
import { useMountedTerminal } from './use-mounted-terminal'
import { LazyAgentView } from '../agent/LazyAgentView'
import { allowSessionDrop, dropSessions } from './session-paste'

interface Props {
  sessionId: string
  projectId: string
}

function handleDragOver(e: React.DragEvent<HTMLDivElement>, sessionId: string): void {
  if (allowSessionDrop(e, sessionId)) return
  if (e.dataTransfer.types.includes('Files')) e.preventDefault()
}

/** Focusing the pane, closing it, and pasting what is dropped on it: file paths, or session context. */
function usePaneHandlers({ sessionId, projectId }: Props) {
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return
      const store = useSessionStore.getState()
      store.setFocusedSession(projectId, sessionId)
      store.clearBellCount(sessionId)
      store.getTerminalInstance(sessionId)?.terminal.focus()
    },
    [projectId, sessionId]
  )

  /**
   * Closing this pane, and only this pane.
   *
   * The titlebar carried a name and nothing else, so a split pane could be
   * opened and never shut: the only way out was Cmd+W, which is invisible and
   * which reads as "close the tab" — the tab being the thing a person is
   * trying not to lose. Same two steps the shortcut takes: leave the layout,
   * then end the session.
   */
  const handleClose = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      recordUse('core.close-tab', 'click')
      useSessionStore.getState().closeSplitLeaf(projectId, sessionId)
      void useSessionStore.getState().closeSession(sessionId)
    },
    [projectId, sessionId]
  )

  function handleDrop(e: React.DragEvent<HTMLDivElement>): void {
    e.preventDefault()
    if (dropSessions(e, sessionId)) return
    const instance = useSessionStore.getState().getTerminalInstance(sessionId)
    if (!instance) return
    const paths = droppedPaths(e.dataTransfer.files)
    if (paths) instance.terminal.paste(paths)
  }
  return { handleMouseDown, handleClose, handleDrop }
}

/** An agent's transcript, or the terminal that useMountedTerminal fills. */
function PaneBody({
  sessionId,
  containerRef,
}: {
  sessionId: string
  containerRef: React.RefObject<HTMLDivElement | null>
}): React.JSX.Element {
  const isAgent = useSessionStore((s) => s.sessions.get(sessionId)?.surface === 'agent')
  if (isAgent) return <LazyAgentView sessionId={sessionId} />
  return <div ref={containerRef} className="leaf-pane__container" />
}

function PaneTitleBar(props: {
  tabTitle: string
  onClose: (e: React.MouseEvent) => void
}): React.JSX.Element {
  return (
    <div className="leaf-pane__titlebar">
      <span className="leaf-pane__title">{props.tabTitle}</span>
      <button
        type="button"
        className="leaf-pane__close"
        aria-label={`Close ${props.tabTitle}`}
        title="Close this pane"
        onClick={props.onClose}
      >
        <X aria-hidden="true" />
      </button>
    </div>
  )
}

export function LeafPane({ sessionId, projectId }: Props): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const isFocused = useSessionStore((s) => s.getFocusedSession(projectId) === sessionId)
  const tabTitle = useSessionStore((s) => s.sessions.get(sessionId)?.tabTitle ?? sessionId)
  useMountedTerminal(containerRef, sessionId)
  const { handleMouseDown, handleClose, handleDrop } = usePaneHandlers({ sessionId, projectId })

  return (
    <div
      className={`leaf-pane${isFocused ? ' leaf-pane--focused' : ''}`}
      role="group"
      aria-label={tabTitle}
      aria-current={isFocused || undefined}
      onMouseDown={handleMouseDown}
      onDragOver={(e) => handleDragOver(e, sessionId)}
      onDrop={handleDrop}
    >
      <PaneTitleBar tabTitle={tabTitle} onClose={handleClose} />
      <PaneBody sessionId={sessionId} containerRef={containerRef} />
    </div>
  )
}
