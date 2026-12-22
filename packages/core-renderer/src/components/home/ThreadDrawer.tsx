import React, { useEffect, useRef } from 'react'
import { ArrowLeft, GitBranch } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import { SESSION_ACTIONS } from '../session/session-actions'
import { useNow } from '../session/useNow'
import { recordUse } from '../../usage/record'
import { useDeskSelection } from './desk-selection'
import { useWorkThreads } from './useWorkThreads'
import { OpenAskSection } from './ThreadDrawerAsk'
import {
  leadSessionOf,
  openNewTerminalOnLane,
  resumableSessionOf,
  startAgentOnBranch,
} from './thread-actions'
import {
  AgentsSection,
  OutputsSection,
  PullRequestSection,
  SummarySection,
  TerminalSection,
  TimelineSection,
} from './ThreadDrawerSections'
import { useOpenInApp } from './open-in-app'
import { StateGlyph } from './StateGlyph'
import { LanesSection, TaskActions, taskFactsOf } from './ThreadDrawerLanes'
import type { WorkThread } from '../../home/work-threads'
import './ThreadDrawer.css'

const MINUTE_MS = 60_000

/** Open the live terminal; else resume a stopped session; else start a new terminal on the first lane. */
function PrimaryTerminalButton({ thread }: { thread: WorkThread }): React.JSX.Element {
  const lead = leadSessionOf(thread)
  const resumable = resumableSessionOf(thread.sessions)
  const lane = thread.lanes[0]
  const [label, run]: [string, () => void] = lead
    ? ['Open terminal', () => SESSION_ACTIONS.onOpen(lead.sessionId)]
    : resumable
      ? ['Resume session', () => SESSION_ACTIONS.onResume?.(resumable)]
      : ['New terminal', () => lane && void openNewTerminalOnLane(lane)]
  return (
    <Button size="sm" variant="primary" disabled={!lead && !resumable && !lane} onClick={run}>
      {label}
    </Button>
  )
}

function DrawerActions({ thread }: { thread: WorkThread }): React.JSX.Element {
  const lead = leadSessionOf(thread)
  const openInApp = useOpenInApp(thread)
  return (
    <div className="desk-dr-h__acts">
      <PrimaryTerminalButton thread={thread} />
      <Button size="sm" disabled={!lead?.projectId} onClick={() => void startAgentOnBranch(thread)}>
        New agent on this branch
      </Button>
      {openInApp && (
        <Button size="sm" onClick={openInApp.open}>
          {openInApp.label}
        </Button>
      )}
    </div>
  )
}

/** The first lane's repo and branch, over the title. */
function TaskPlace({ thread }: { thread: WorkThread }): React.JSX.Element {
  const lane = thread.lanes[0]
  return (
    <div className="desk-dr-h__top">
      <span className="desk-sw" style={{ background: lane?.repoColor ?? undefined }} />
      {lane?.repoName}
      {lane && (
        <>
          <span>·</span>
          <GitBranch aria-hidden="true" />
          <span className="desk-dr-h__branch">{lane.branch}</span>
        </>
      )}
    </div>
  )
}

function ThreadDrawerHeader({
  thread,
  now,
  onBack,
}: {
  thread: WorkThread
  now: number
  onBack: () => void
}): React.JSX.Element {
  return (
    <div className="desk-dr-h">
      <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack}>
        Home
      </Button>
      <TaskPlace thread={thread} />
      <h1>
        <StateGlyph state={thread.state} inferred={thread.inferred} />{' '}
        {thread.ticketKey && <span className="desk-dr-h__key">{thread.ticketKey}</span>}{' '}
        {thread.title}
      </h1>
      <p className="task-summary">{taskFactsOf(thread, now)}</p>
      <DrawerActions thread={thread} />
    </div>
  )
}

/** The lanes side by side, then what is happening beside the outputs and the task's actions. */
function TaskPageBody({ thread, now }: { thread: WorkThread; now: number }): React.JSX.Element {
  return (
    <div className="desk-dr-b">
      <OpenAskSection thread={thread} />
      <LanesSection thread={thread} />
      <TerminalSection thread={thread} />
      <div className="task-page__columns">
        <div className="task-page__main">
          <SummarySection thread={thread} />
          <AgentsSection thread={thread} now={now} />
          <TimelineSection thread={thread} now={now} />
        </div>
        <div className="task-page__side">
          <OutputsSection thread={thread} />
          <PullRequestSection thread={thread} />
          <TaskActions thread={thread} />
        </div>
      </div>
    </div>
  )
}

/** Escape and the shell's own focus return reach the row that was pressed; this covers a row that was not focused. */
function useReturnFocusToRow(key: string | undefined): void {
  useEffect(() => {
    if (key === undefined) return
    return () => {
      const rows = document.querySelectorAll<HTMLElement>('[data-thread-key]')
      Array.from(rows)
        .find((row) => row.dataset.threadKey === key)
        ?.focus()
    }
  }, [key])
}

/** The pressed row leaves with Today, so the page takes focus: Home's Escape then closes it. */
function usePageFocus(key: string | undefined): React.RefObject<HTMLElement | null> {
  const page = useRef<HTMLElement>(null)
  useEffect(() => {
    if (key !== undefined) page.current?.focus({ preventScroll: true })
  }, [key])
  return page
}

/** The open task as a page: its lanes side by side, then what is happening beside its outputs. */
export function ThreadDrawer(): React.JSX.Element | null {
  const openKey = useDeskSelection((s) => s.openThreadKey)
  const closeThread = useDeskSelection((s) => s.closeThread)
  const { allThreads } = useWorkThreads()
  const now = useNow(MINUTE_MS)
  const thread = allThreads.find((t) => t.key === openKey)
  useReturnFocusToRow(thread?.key)
  const page = usePageFocus(thread?.key)
  const openedKey = thread?.key
  useEffect(() => {
    if (openedKey !== undefined) recordUse('core.home.thread-drawer', 'click')
  }, [openedKey])
  const missing = openKey !== null && thread === undefined
  useEffect(() => {
    if (missing) closeThread()
  }, [missing, closeThread])
  if (!thread) return null
  return (
    <section className="desk__body task-page" aria-label={thread.title} tabIndex={-1} ref={page}>
      <ThreadDrawerHeader thread={thread} now={now} onBack={closeThread} />
      <TaskPageBody thread={thread} now={now} />
    </section>
  )
}
