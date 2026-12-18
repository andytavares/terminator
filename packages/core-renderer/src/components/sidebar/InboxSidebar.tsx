import React, { useEffect, useMemo, useState } from 'react'
import {
  AlarmClock,
  Check,
  ChevronRight,
  ListChecks,
  Paperclip,
  Pin,
  RotateCcw,
  X,
} from 'lucide-react'
import { Chip, IconButton } from '@terminator/extension-ui'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { useSessionStore } from '../../stores/session.store'
import { attachSessions } from '../../stores/attached-context.store'
import { useExtensionRegistry } from '../../extensions/registry'
import { revealSession } from '../../terminal/navigate-to-session'
import { resumeSession } from '../../terminal/start-session'
import { useNow } from '../session/useNow'
import { useWorkThreads } from '../home/useWorkThreads'
import { useDeskSelection } from '../home/desk-selection'
import { leadSessionOf, resumableSessionOf } from '../home/thread-actions'
import { openAsk, openInExtension, untilLabel } from '../home/desk-actions'
import { useOpenInApp, type OpenInApp } from '../home/open-in-app'
import { useDeskModel } from '../home/useDeskModel'
import { compactAge } from '../home/thread-format'
import { StateGlyph } from '../home/StateGlyph'
import { SnoozeMenu } from '../home/SnoozeMenu'
import { InFlightMenu, settleWithUndo, useWorkMenu } from '../home/InFlightMenu'
import { RenameField } from '../home/RenameField'
import { useTaskRename, type TaskRename } from '../home/useTaskRename'
import { carryThread, useDraggedThread } from '../home/thread-drag'
import { useWorkMarks } from '../../home/work-marks'
import { askingLaneOf } from '../../home/ask-threads'
import { runAskAction } from '../home/desk-actions'
import type { DeskAsk } from '../../home/core-asks'
import { isSettled, type WorkMarks } from '../../home/settle'
import {
  asksHiddenByRepo,
  countLineOf,
  filterInbox,
  firstAskByThread,
  inboxAsks,
  inboxSections,
  inboxView,
  useInboxFilter,
  withKnownRepo,
  type InboxFilter,
  type InboxSections,
} from './inbox'
import { ThreadEnvironmentLine } from '../environments/EnvironmentLine'
import { useHandoffsStore } from '../../stores/handoffs.store'
import { handoffsOfSessions, orderHandoffs } from '../handoffs/handoff-order'
import { InboxWorkspaces } from './InboxWorkspaces'
import type { SidebarDialog } from './SidebarDialogs'
import { AskActions, AskBody, answeredOnHome, visibleChoices } from './InboxAskCard'
import { useShownInMain } from './useShownInMain'
import { threadStandsForShown } from '../../sidebar/shown-in-main'
import { useAsksOnHome } from '../home/asks-on-home'
import { InboxControls, type Repo, type SelectWorkspaceTab } from './InboxControls'
import type { WorkThread } from '../../home/work-threads'
import '../home/InFlight.css'
import './InboxSidebar.css'

const MINUTE_MS = 60_000
const CARD = '[data-inbox-card]'

interface InboxSidebarProps {
  now?: number
  openDialog: (dialog: SidebarDialog) => void
  onSelectWorkspaceTab: SelectWorkspaceTab
}

/** The workspaces as the Inbox lists them. A removed workspace must not stay the filter: it would
 *  hide every card and draw no chip. */
export function useInboxRepos(): Repo[] {
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const repos = useMemo(
    () => workspaces.map((w) => ({ id: w.id, root: w.folderPath, name: w.name, color: w.color })),
    [workspaces]
  )
  useEffect(() => {
    const { filter, setFilter } = useInboxFilter.getState()
    const known = withKnownRepo(
      filter,
      repos.map((r) => r.root)
    )
    if (known !== filter) setFilter(known)
  }, [repos])
  return repos
}

/** Drops the settle, pin and snooze marks of work that no longer exists. */
function useForgetGoneMarks(allThreads: readonly WorkThread[]): void {
  useEffect(() => {
    useWorkMarks.getState().forgetGone(new Set(allThreads.map((t) => t.key)), Date.now())
  }, [allThreads])
}

/** The Inbox sidebar: Home's work threads as cards, joined from the live stores. */
export function InboxSidebar({
  now,
  openDialog,
  onSelectWorkspaceTab,
}: InboxSidebarProps): React.JSX.Element {
  const { threads, settledThreads, allThreads } = useWorkThreads()
  const { asks } = useDeskModel()
  const clock = useNow(MINUTE_MS)
  const repos = useInboxRepos()
  // The Inbox draws its own settled section, so it takes the settled threads back.
  const shown = useMemo(() => [...threads, ...settledThreads], [threads, settledThreads])
  useForgetGoneMarks(allThreads)
  return (
    <InboxList
      threads={shown}
      asks={asks}
      now={now ?? clock}
      repos={repos}
      openDialog={openDialog}
      onSelectWorkspaceTab={onSelectWorkspaceTab}
    />
  )
}

interface InboxListProps {
  threads: readonly WorkThread[]
  /** Every ask, in `orderAsks` order; the first one of a work item is the one its card shows. */
  asks: readonly DeskAsk[]
  now: number
  repos: readonly Repo[]
  openDialog: (dialog: SidebarDialog) => void
  onSelectWorkspaceTab: SelectWorkspaceTab
}

/** Search and the filter, the count line, the sections, then the settled section.
 * @internal */
export function InboxList(props: InboxListProps): React.JSX.Element {
  const { threads: all, now } = props
  const { filter, setFilter } = useInboxFilter()
  const marks = useWorkMarks()
  const asks = inboxAsks(props.asks)
  const threads = inboxView(all, asks)
  const sections = inboxSections(filterInbox(threads, filter), marks, now)
  const askOf = firstAskByThread(asks, threads)
  const active = [...sections.needsYou, ...sections.running, ...sections.other]
  const searching = filter.text !== ''
  const unsettled = threads.filter((t) => !isSettled(t, marks, now))
  return (
    <div className="inbox" onKeyDown={(event) => onInboxKey(event, { askOf, active })}>
      <InboxControls filter={filter} onChange={setFilter} {...props}>
        <InboxSummary sections={sections} repos={props.repos} />
      </InboxControls>
      <div className="inbox__scroll">
        <HiddenAsksLine threads={unsettled} />
        <InboxCards sections={sections} askOf={askOf} marks={marks} now={now} />
        <EmptyLine shown={active.length === 0 && props.repos.length > 0}>
          {emptyText(filter, sections.settled.length > 0)}
        </EmptyLine>
        <SettledSection threads={sections.settled} marks={marks} now={now} searching={searching} />
        <InboxWorkspaces {...props} threads={unsettled} />
      </div>
    </div>
  )
}

interface CardsProps {
  sections: InboxSections
  askOf: ReadonlyMap<string, DeskAsk>
  marks: WorkMarks
  now: number
}

/** The one labeled list of every unsettled work item, in section order. */
function InboxCards({ sections, askOf, marks, now }: CardsProps): React.JSX.Element {
  const rowOf = (thread: WorkThread) => (
    <InboxCard key={thread.key} thread={thread} now={now} marks={marks} />
  )
  return (
    <ul className="inbox__cards" aria-label="Inbox">
      <InboxSection title="Needs you" threads={sections.needsYou} asking>
        {(thread) => (
          <AskCard key={thread.key} thread={thread} ask={askOf.get(thread.key)} now={now} />
        )}
      </InboxSection>
      <InboxSection title="Working" threads={sections.running}>
        {rowOf}
      </InboxSection>
      <InboxSection title="Quiet" threads={sections.other}>
        {rowOf}
      </InboxSection>
    </ul>
  )
}

interface SectionProps {
  title: string
  threads: readonly WorkThread[]
  asking?: boolean
  children: (thread: WorkThread) => React.ReactNode
}

/** A heading with its count over the section's cards; an empty section draws nothing. */
function InboxSection({
  title,
  threads,
  asking,
  children,
}: SectionProps): React.JSX.Element | null {
  if (threads.length === 0) return null
  return (
    <>
      <li role="presentation" className="inbox__heading-row">
        <h3 className={`inbox__heading${asking ? ' inbox__heading--ask' : ''}`}>
          {title} <span>{threads.length}</span>
        </h3>
      </li>
      {threads.map(children)}
    </>
  )
}

interface SummaryProps {
  sections: InboxSections
  repos: readonly Repo[]
}

/** "1 needs you · 2 running", and the chosen repo as a chip that clears it; on the toolbar's row. */
function InboxSummary({ sections, repos }: SummaryProps) {
  const { filter, setFilter } = useInboxFilter()
  const counts = countLineOf(sections)
  const repo = repos.find((r) => r.root === filter.repoRoot)
  return (
    <div className="inbox__summary">
      {counts && <span className="inbox__count">{counts}</span>}
      {repo && (
        <Chip>
          {repo.name}
          <IconButton
            size="sm"
            icon={X}
            label="Clear workspace filter"
            onClick={() => setFilter({ ...filter, repoRoot: null })}
          />
        </Chip>
      )}
    </div>
  )
}

/** The line under the cards when none match. With no workspace the Workspaces section speaks. */
function EmptyLine({ shown, children }: { shown: boolean; children: string }) {
  return shown ? <div className="inbox__empty">{children}</div> : null
}

function emptyText(filter: InboxFilter, settledMatch: boolean): string {
  if (!filter.text && !filter.repoRoot) return 'Nothing needs you'
  return settledMatch ? 'No active work matches' : 'No work matches'
}

/** "2 needs you in web", over the cards, when the repo filter hides asks. */
function HiddenAsksLine({ threads }: { threads: readonly WorkThread[] }) {
  const { filter, setFilter } = useInboxFilter()
  const { count, repoNames } = asksHiddenByRepo(threads, filter)
  if (count === 0) return null
  const where = repoNames.length === 1 ? repoNames[0] : 'other workspaces'
  return (
    <div className="inbox__hidden-asks">
      <span>{`${count} needs you in ${where}`}</span>
      <button
        type="button"
        className="inbox__show"
        onClick={() => setFilter({ ...filter, repoRoot: null })}
      >
        Show
      </button>
    </div>
  )
}

const CHOICE_KEY = /^[1-9]$/

/** A number key on an ask card answers that choice, when the card shows it. Settled and other
 *  cards are not ask cards, so a key there does nothing. */
function answerWithKey(event: React.KeyboardEvent, askOf: ReadonlyMap<string, DeskAsk>): void {
  const card = event.target as HTMLElement
  if (!card.matches(`.inbox-ask > ${CARD}`) || !CHOICE_KEY.test(event.key)) return
  const ask = askOf.get(card.dataset.threadKey ?? '')
  if (!ask || !visibleChoices(ask).some((choice) => choice.number === Number(event.key))) return
  // An ask Home lists is answered there, so its number keys here do nothing.
  const { activeGlobalTabId } = useExtensionRegistry.getState()
  if (answeredOnHome(ask, activeGlobalTabId, useAsksOnHome.getState().ids)) return
  event.preventDefault()
  void runAskAction(ask, `choice-${event.key}`)
}

interface KeyContext {
  askOf: ReadonlyMap<string, DeskAsk>
  /** The unsettled work items, which E can settle. */
  active: readonly WorkThread[]
}

/** E on an unsettled card settles it, with Undo in the toast, as the Settle button does. */
function settleWithKey(event: React.KeyboardEvent, active: readonly WorkThread[]): void {
  const card = event.target as HTMLElement
  if (event.key !== 'e' || !card.matches(CARD)) return
  const thread = active.find((t) => t.key === card.dataset.threadKey)
  if (!thread) return
  event.preventDefault()
  settleWithUndo(thread)
}

/** Arrow keys move between cards, and from the search field onto the first one. Keys from
 * anything else (a menu, a Snooze menu) are theirs. Number keys answer the focused ask card, and E
 * settles the focused card. */
function onInboxKey(event: React.KeyboardEvent<HTMLDivElement>, keys: KeyContext): void {
  answerWithKey(event, keys.askOf)
  settleWithKey(event, keys.active)
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const from = event.target as HTMLElement
  if (!from.matches(`${CARD}, input[type="search"], input[aria-label="Search"]`)) return
  const cards = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(CARD))
  const at = cards.indexOf(document.activeElement as HTMLElement)
  const next = event.key === 'ArrowDown' ? at + 1 : at - 1
  if (cards.length === 0 || (at < 0 && event.key === 'ArrowUp')) return
  event.preventDefault()
  cards[Math.min(Math.max(next, 0), cards.length - 1)].focus()
}

/** The open session of the lane that asks, or undefined when it has none. */
function askingSessionOf(thread: WorkThread): string | undefined {
  const lane = askingLaneOf(thread)
  return lane?.sessionIds.find((id) =>
    thread.sessions.some((s) => s.sessionId === id && !s.isClosed)
  )
}

/** Shows the asking lane's session when the work needs you, else the thread's most recent session,
 * else resumes a stopped one, else its extension's view, else its drawer on Home. */
function openWorkItem(thread: WorkThread): void {
  const asking = thread.state === 'needs-you' ? askingSessionOf(thread) : undefined
  if (asking) return revealSession(asking)
  const lead = leadSessionOf(thread)
  if (lead) return revealSession(lead.sessionId)
  const resumable = resumableSessionOf(thread.sessions)
  if (resumable) return void resumeSession(resumable)
  if (thread.opensIn !== null) return void openInExtension(thread.opensIn.source, thread.opensIn)
  useExtensionRegistry.getState().setActiveGlobalTab('core.home')
  useDeskSelection.getState().openThread(thread.key)
}

interface CardProps {
  thread: WorkThread
  now: number
  marks: WorkMarks
  settled?: boolean
}

interface CardLook {
  pinned: boolean
  held: boolean
  ask: boolean
  /** The card's terminal is the one on screen. */
  current: boolean
}

function cardClass({ pinned, held, ask, current }: CardLook): string {
  const classes = ['inbox-card', pinned && 'inbox-card--pinned', held && 'inbox-card--dragging']
  return [...classes, current && 'inbox-card--current', ask && 'inbox-ask']
    .filter(Boolean)
    .join(' ')
}

/** Whether the main area shows a terminal of this work item. */
function useShownHere(thread: WorkThread): boolean {
  const shown = useShownInMain()
  return threadStandsForShown(
    shown,
    thread.sessions.map((session) => session.sessionId)
  )
}

/** The repo, then ` · branch` unless the branch is already the title; the asking lane's. */
function cardWhereOf(thread: WorkThread): string | null {
  const lane = askingLaneOf(thread)
  if (!lane) return null
  return lane.branch === thread.title ? lane.repoName : `${lane.repoName} · ${lane.branch}`
}

/** The repo's colour, as a swatch at the head of the card's meta line. */
function RepoSwatch({ thread }: { thread: WorkThread }): React.JSX.Element | null {
  const color = askingLaneOf(thread)?.repoColor
  if (!color) return null
  return <i className="inbox-card__swatch" aria-hidden="true" style={{ background: color }} />
}

interface TerminalLine {
  /** What a click does with a terminal: show an open one, bring back a stopped one, or neither. */
  kind: 'open' | 'resume' | 'none'
  text: string
  /** The session a click acts on; empty when there is none. */
  name: string
}

/** The terminal a click on the card reaches, as the card's second line shows it. */
function terminalLineOf(thread: WorkThread): TerminalLine {
  const lead = leadSessionOf(thread)
  if (lead) {
    const others = thread.sessions.filter((s) => !s.isClosed).length - 1
    return {
      kind: 'open',
      text: others > 0 ? `${lead.name} +${others}` : lead.name,
      name: lead.name,
    }
  }
  const resumable = resumableSessionOf(thread.sessions)
  if (resumable) return { kind: 'resume', text: `Resume ${resumable.name}`, name: resumable.name }
  return { kind: 'none', text: 'No terminal', name: '' }
}

/** The title and where a click on the card goes. */
function openTitleOf(thread: WorkThread, line: TerminalLine, openInApp: OpenInApp | null): string {
  if (line.kind === 'open') return `${thread.title}. Opens ${line.name}.`
  if (line.kind === 'resume') return `${thread.title}. Resumes ${line.name}.`
  if (openInApp) return `${thread.title}. ${openInApp.label.replace(/^Open /, 'Opens ')}.`
  return `${thread.title}. Opens details on Home.`
}

/** The glyph and title; under them the repo's swatch, the lane, its terminal, then what the work
 *  does now. The terminal stays so two cards in one workspace never read as the same work. */
function CardBody({ thread, line }: { thread: WorkThread; line: TerminalLine }): React.JSX.Element {
  const second = [cardWhereOf(thread), line.text, thread.nowLine].filter(Boolean).join(' · ')
  return (
    <>
      <StateGlyph
        state={thread.state}
        inferred={thread.inferred}
        reason={thread.nowLine || undefined}
      />
      <span className="inbox-card__title">{thread.title}</span>
      <span className="inbox-card__line">
        <RepoSwatch thread={thread} />
        {second}
      </span>
    </>
  )
}

interface OpenButtonProps {
  thread: WorkThread
  /** The ask the card shows; a click then opens where the ask came from, as Open does. */
  ask?: DeskAsk
  title: string
  children: React.ReactNode
}

/** The card's open button: a click shows the work, and a drag carries it to an agent tab. */
function OpenButton({ thread, ask, title, children }: OpenButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      className="inbox-card__open"
      data-inbox-card
      data-thread-key={thread.key}
      title={title}
      draggable
      onDragStart={(event) => carryThread(event, thread)}
      onDragEnd={() => useDraggedThread.setState({ thread: null })}
      onClick={() => (ask ? void openAsk(ask) : openWorkItem(thread))}
    >
      {children}
    </button>
  )
}

interface CardOpenAreaProps {
  thread: WorkThread
  rename: TaskRename
}

/** The open button, or the title field while renaming: a field cannot sit inside a button. */
function CardOpenArea({ thread, rename }: CardOpenAreaProps): React.JSX.Element {
  const openInApp = useOpenInApp(thread)
  const line = terminalLineOf(thread)
  if (rename.renaming) {
    return (
      // The field keeps the native menu, for paste; the card's work menu stays shut.
      <div className="inbox-card__open" onContextMenu={(e) => e.stopPropagation()}>
        <RenameField thread={thread} onRename={rename.finish} onCancelRename={rename.cancel} />
      </div>
    )
  }
  return (
    <OpenButton thread={thread} title={openTitleOf(thread, line, openInApp)}>
      <CardBody thread={thread} line={line} />
    </OpenButton>
  )
}

function InboxCard({ thread, now, marks, settled = false }: CardProps): React.JSX.Element {
  const held = useDraggedThread((s) => s.thread?.key === thread.key)
  const pinned = thread.key in marks.pinned
  const current = useShownHere(thread)
  const workMenu = useWorkMenu()
  const rename = useTaskRename(thread)
  return (
    <li
      className={cardClass({ pinned, held, ask: false, current })}
      aria-label={thread.title}
      aria-current={current || undefined}
      onContextMenu={workMenu.openWorkMenu}
    >
      <CardOpenArea thread={thread} rename={rename} />
      <div className="inbox-card__end">
        <CardAge thread={thread} now={now} pinned={pinned} />
        <CardActions thread={thread} now={now} pinned={pinned} settled={settled}>
          <InFlightMenu thread={thread} onStartRename={rename.begin} workMenu={workMenu} />
        </CardActions>
      </div>
      <ThreadEnvironmentLine thread={thread} />
      <ThreadHandoffLine thread={thread} />
    </li>
  )
}

/** "2 handoffs for you": opens the Handoffs tab on the first one in order. Nothing when none. */
function ThreadHandoffLine({ thread }: { thread: WorkThread }): React.JSX.Element | null {
  const handoffs = useHandoffsStore((s) => s.handoffs)
  const open = handoffsOfSessions(orderHandoffs(handoffs), thread.sessions)
  if (open.length === 0) return null
  const openFirst = () => {
    useHandoffsStore.getState().focus(open[0].id)
    useExtensionRegistry.getState().setActiveGlobalTab('core.handoffs')
  }
  return (
    <button type="button" className="inbox-card__handoffs" onClick={openFirst}>
      <ListChecks aria-hidden="true" />
      {`${open.length} ${open.length === 1 ? 'handoff' : 'handoffs'} for you`}
    </button>
  )
}

interface AskCardProps {
  thread: WorkThread
  /** The work item's first ask; undefined when only its state says it needs you. */
  ask: DeskAsk | undefined
  now: number
}

/** A work item that needs you: the question in full, its numbered choices, and Open. */
function AskCard({ thread, ask, now }: AskCardProps): React.JSX.Element {
  const held = useDraggedThread((s) => s.thread?.key === thread.key)
  const pinned = useWorkMarks((s) => thread.key in s.pinned)
  const current = useShownHere(thread)
  return (
    <li
      className={cardClass({ pinned, held, ask: true, current })}
      aria-label={thread.title}
      aria-current={current || undefined}
    >
      <OpenButton thread={thread} ask={ask} title={`${thread.title}. Opens the asking terminal.`}>
        <AskBody thread={thread} ask={ask} now={now} />
      </OpenButton>
      <div className="inbox-card__end">
        <CardActions thread={thread} now={now} pinned={pinned} settled={false} />
      </div>
      <AskActions ask={ask} onOpenThread={() => openWorkItem(thread)} />
    </li>
  )
}

interface PinnedCardProps {
  thread: WorkThread
  now: number
  pinned: boolean
  settled?: boolean
}

/** How long ago the work moved, or when a snooze ends. */
function CardAge({ thread, now, pinned }: PinnedCardProps): React.JSX.Element {
  const until = useWorkMarks((s) => s.snoozed[thread.key])
  const snoozed = until !== undefined && until > now
  return (
    <span className="inbox-card__age">
      {pinned && <Pin aria-label="Pinned" data-tooltip="Pinned" />}
      {snoozed && (
        <AlarmClock
          aria-label="Snoozed until"
          data-tooltip={`Snoozed until ${untilLabel(until)}`}
        />
      )}
      {snoozed ? untilLabel(until) : compactAge(now - thread.lastActivity)}
    </span>
  )
}

function SnoozeButton({ threadKey, now }: { threadKey: string; now: number }) {
  const [snoozing, setSnoozing] = useState(false)
  return (
    <span className="inbox-card__snooze">
      <IconButton size="sm" icon={AlarmClock} label="Snooze" onClick={() => setSnoozing(true)} />
      {snoozing && (
        <SnoozeMenu
          now={now}
          onPick={(until) => {
            setSnoozing(false)
            useWorkMarks.getState().snooze(threadKey, until)
          }}
          onClose={() => setSnoozing(false)}
        />
      )}
    </span>
  )
}

function OpenInAppButton({ thread }: { thread: WorkThread }): React.JSX.Element | null {
  const openInApp = useOpenInApp(thread)
  if (!openInApp) return null
  return (
    <IconButton size="sm" icon={openInApp.icon} label={openInApp.label} onClick={openInApp.open} />
  )
}

/** The agent tab on screen in the active project, or null when it shows a terminal. */
function useShownAgentTab() {
  const projectId = useWorkspaceStore((s) => s.activeProjectId)
  const tabId = useSessionStore((s) => (projectId ? s.getActiveSessionForProject(projectId) : null))
  const session = useSessionStore((s) => (tabId ? s.sessions.get(tabId) : undefined))
  return session?.surface === 'agent' ? session : null
}

function AttachButton({ thread }: { thread: WorkThread }): React.JSX.Element | null {
  const tab = useShownAgentTab()
  const sessionIds = thread.lanes.flatMap((lane) => lane.sessionIds).filter((id) => id !== tab?.id)
  if (!tab || sessionIds.length === 0) return null
  return (
    <IconButton
      size="sm"
      icon={Paperclip}
      label={`Attach to ${tab.tabTitle}`}
      onClick={() => void attachSessions(tab.id, sessionIds)}
    />
  )
}

function SettleOrRestore({ thread, settled }: { thread: WorkThread; settled: boolean }) {
  if (settled) {
    return (
      <IconButton
        size="sm"
        icon={RotateCcw}
        label="Restore"
        onClick={() => useWorkMarks.getState().restore(thread.key, Date.now())}
      />
    )
  }
  return <IconButton size="sm" icon={Check} label="Settle" onClick={() => settleWithUndo(thread)} />
}

interface CardActionsProps extends PinnedCardProps {
  /** Extra controls after the built-in ones, such as the work menu. */
  children?: React.ReactNode
}

function CardActions({
  thread,
  now,
  pinned,
  settled = false,
  children,
}: CardActionsProps): React.JSX.Element {
  const marks = useWorkMarks.getState
  return (
    <div className="inbox-card__actions">
      <IconButton
        size="sm"
        icon={Pin}
        label={pinned ? 'Unpin' : 'Pin'}
        pressed={pinned}
        onClick={() => marks().togglePin(thread.key, now)}
      />
      <AttachButton thread={thread} />
      <OpenInAppButton thread={thread} />
      <SnoozeButton threadKey={thread.key} now={now} />
      <SettleOrRestore thread={thread} settled={settled} />
      {children}
    </div>
  )
}

interface SettledProps {
  threads: WorkThread[]
  marks: WorkMarks
  now: number
  searching: boolean
}

function settledLabel(count: number, searching: boolean): string {
  if (!searching) return `${count} settled`
  return `${count} settled ${count === 1 ? 'match' : 'matches'}`
}

/** "N settled", folded until opened; open while searching, so its matches show. */
function SettledSection({ threads, marks, now, searching }: SettledProps) {
  // A search opens the section, unless it was folded during a search.
  const [opened, setOpen] = useState(false)
  const [foldedInSearch, setFoldedInSearch] = useState(false)
  const open = searching ? !foldedInSearch : opened
  const toggle = (): void => (searching ? setFoldedInSearch(open) : setOpen(!open))
  if (threads.length === 0) return null
  return (
    <section className="inbox__settled">
      <button type="button" className="inbox__settled-toggle" aria-expanded={open} onClick={toggle}>
        <ChevronRight aria-hidden="true" className={open ? 'inbox__chevron--open' : undefined} />
        {settledLabel(threads.length, searching)}
      </button>
      {open && (
        <ul className="inbox__cards" aria-label="Settled">
          {threads.map((thread) => (
            <InboxCard key={thread.key} thread={thread} now={now} marks={marks} settled />
          ))}
        </ul>
      )}
    </section>
  )
}
