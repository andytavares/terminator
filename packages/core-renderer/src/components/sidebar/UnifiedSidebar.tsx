import type React from 'react'
import { Suspense, lazy, useEffect, useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { SegmentedControl } from '@terminator/extension-ui'
import type { Workspace } from '../../../../core-shared/src/types/index'
import { useExtensionRegistry } from '../../extensions/registry'
import { useWorkThreads } from '../home/useWorkThreads'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { useChangeStatsStore } from '../../stores/change-stats.store'
import { useIntegrationsStore } from '../../stores/integrations.store'
import { useSessionRecordsStore } from '../../stores/session-records.store'
import { useSettingsStore } from '../../stores/settings.store'
import type { BranchRow as BranchRowData } from '../../sidebar/branch-rows'
import { mergeReorder } from '../../sidebar/manual-order'
import type { WorkItem } from '../../sidebar/work-item'
import { useDismissSurfaceOnClick } from '../../hooks/useDismissSurfaceOnClick'
import { useHomeDir } from '../../hooks/useHomeDir'
import { useSessionFacts } from '../session/useSessionFacts'
import { SidebarHeader } from './SidebarHeader'
import { FilterMenu } from './FilterMenu'
import { DisplayMenu } from './DisplayMenu'
import { useBranchActions } from './branch-actions'
import { IssueDialogs, SidebarDialogs, useSidebarDialog } from './SidebarDialogs'
import { RepoGroupList, useSidebarCollapse, type RowContext } from './SidebarList'
import { TaskGroupList } from './TaskSections'
import { ScratchSection } from './ScratchSection'
import { useSidebarData, useSidebarRows, type SidebarData } from './useSidebarRows'
import { useSidebarViews, type SidebarViews } from './useSidebarViews'
import { useSidebarWidth } from './useSidebarWidth'
import { useDeckGrouping, type DeckGrouping } from './deck-grouping'
import { useEditorName } from './workspace-menu'
import './UnifiedSidebar.css'

// Its own chunk: the app shell has a size budget (electron.vite.config.ts).
const InboxSidebar = lazy(() => import('./InboxSidebar').then((m) => ({ default: m.InboxSidebar })))

interface UnifiedSidebarProps {
  activeWorkspaceTabId: string | null
  onSelectWorkspaceTab: (workspaceId: string, tabId: string) => void
  onSelectProject?: () => void
  onNewScratch: () => void
  activeScratchSessionId: string | null
  onSelectScratchSession: (sessionId: string) => void
  visible: boolean
  /** Above the work: the deck's head and its places. */
  top?: React.ReactNode
  /** Under the work: the deck's footer. */
  bottom?: React.ReactNode
  /** Injected by tests so relative times and staleness are deterministic. */
  now?: number
}

export function UnifiedSidebar(props: UnifiedSidebarProps): React.JSX.Element {
  const { width, sidebarRef, onResizeMouseDown, onResizeDoubleClick } = useSidebarWidth()
  const { data, views, rows, dialogs, links, ctx } = useUnifiedSidebar(props)
  const dismissSurfaceHandlers = useDismissSurfaceOnClick()
  const className = useSidebarClassName(props.visible)

  return (
    <>
      <div
        ref={sidebarRef}
        role="complementary"
        aria-label="Sidebar"
        className={className}
        style={{ width }}
      >
        {props.top}
        <div className="deck-work" {...dismissSurfaceHandlers}>
          <SidebarContent props={props} views={views} rows={rows} ctx={ctx} dialogs={dialogs} />
        </div>
        {props.bottom}
        <ResizeHandle onMouseDown={onResizeMouseDown} onDoubleClick={onResizeDoubleClick} />
      </div>
      <IssueDialogs {...data} />
      <SidebarDialogs
        dialog={dialogs.dialog}
        close={dialogs.close}
        factsBySessionId={links.factsBySessionId}
      />
    </>
  )
}

/** Hidden or shown; the width slides only once settings have loaded, so their first answer
 * (Home hides the sidebar) does not move it under a pointer at startup. */
function useSidebarClassName(visible: boolean): string {
  const settingsLoaded = useSettingsStore((s) => s.globalSettings !== null)
  return [
    'unified-sidebar',
    !visible && 'unified-sidebar--hidden',
    settingsLoaded && 'unified-sidebar--animated',
  ]
    .filter(Boolean)
    .join(' ')
}

interface ContentProps {
  props: UnifiedSidebarProps
  views: SidebarViews
  rows: Rows
  ctx: RowContext
  dialogs: ReturnType<typeof useSidebarDialog>
}

const GROUPINGS = [
  { value: 'state', label: 'State' },
  { value: 'repo', label: 'Repo' },
  { value: 'task', label: 'Task' },
] as const

/** The work, under a heading that picks its grouping: by State (the Inbox), by Repo (the tree),
 * or by Task. */
function SidebarContent({ props, views, rows, ctx, dialogs }: ContentProps): React.JSX.Element {
  const { grouping, setGrouping } = useDeckGrouping()
  return (
    <>
      <div className="deck-work-heading">
        <h2>Work</h2>
        <SegmentedControl
          label="Group work by"
          size="sm"
          options={GROUPINGS}
          value={grouping}
          onChange={setGrouping}
        />
      </div>
      <GroupedWork grouping={grouping} {...{ props, views, rows, ctx, dialogs }} />
    </>
  )
}

function GroupedWork(props: ContentProps & { grouping: DeckGrouping }): React.JSX.Element {
  if (props.grouping !== 'state') return <TreeWork {...props} />
  return (
    <Suspense fallback={null}>
      <InboxSidebar
        now={props.props.now}
        openDialog={props.dialogs.open}
        onSelectWorkspaceTab={props.props.onSelectWorkspaceTab}
      />
    </Suspense>
  )
}

/** The tree's controls and list, by repo as the view says, or by task. */
function TreeWork({
  grouping,
  props,
  views,
  rows,
  ctx,
  dialogs,
}: ContentProps & { grouping: DeckGrouping }): React.JSX.Element {
  const groupBy = grouping === 'task' ? 'task' : ctx.groupBy
  return (
    <>
      <SidebarControls
        views={views}
        rows={rows}
        onAddWorkspace={() => dialogs.open({ kind: 'create-workspace' })}
      />
      <SidebarListBody
        props={props}
        rows={rows}
        ctx={{ ...ctx, groupBy }}
        searchQuery={views.searchQuery}
      />
    </>
  )
}

interface ListBodyProps {
  props: UnifiedSidebarProps
  rows: Rows
  ctx: RowContext
  searchQuery: string
}

/** The repos, the scratch section, and what to say when there is nothing to list. */
function SidebarListBody({ props, rows, ctx, searchQuery }: ListBodyProps): React.JSX.Element {
  const { groups, scratch } = rows
  return (
    <div className="unified-sidebar__list">
      {ctx.groupBy === 'task' ? (
        <TaskGroupList groups={groups} ctx={ctx} />
      ) : (
        <RepoGroupList groups={groups} ctx={ctx} />
      )}
      {(scratch.length > 0 || groups.length > 0) && (
        <ScratchSection
          scratch={scratch}
          sessions={rows.sessions}
          workItems={ctx.workItems}
          now={rows.clock}
          onNewScratch={props.onNewScratch}
          activeScratchSessionId={props.activeScratchSessionId}
          onSelectScratchSession={props.onSelectScratchSession}
        />
      )}
      {groups.length === 0 && (
        <div className="unified-sidebar__empty">
          {searchQuery ? `No branches match "${searchQuery}"` : 'No branches yet'}
        </div>
      )}
    </div>
  )
}

interface ResizeHandleProps {
  onMouseDown: (e: React.MouseEvent) => void
  onDoubleClick: () => void
}

function ResizeHandle({ onMouseDown, onDoubleClick }: ResizeHandleProps): React.JSX.Element {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      className="unified-sidebar__resize-handle"
      onMouseDown={onMouseDown}
      onDoubleClick={onDoubleClick}
      // Resizing the sidebar is not a move away from what the main area shows.
      onClick={(e) => e.stopPropagation()}
    />
  )
}

/** The list's state: its views, the rows they show, the open dialog, and the row context. */
function useUnifiedSidebar(props: UnifiedSidebarProps) {
  const views = useSidebarViews()
  const data = useSidebarData()
  useSidebarSources(data)
  const links = useSessionLinks()
  const { view, views: saved } = views
  const rows = useSidebarRows({
    data,
    view,
    views: saved,
    now: props.now,
    workItems: links.workItems,
  })
  const dialogs = useSidebarDialog()
  const ctx = useRowContext({ props, data, views, rows, dialogs, links })
  return { data, views, rows, dialogs, links, ctx }
}

type Rows = ReturnType<typeof useSidebarRows>

interface ControlsProps {
  views: SidebarViews
  rows: Rows
  onAddWorkspace: () => void
}

/** Search, then the Filter and Display menus, in the header. */
function SidebarControls({ views, rows, onAddWorkspace }: ControlsProps): React.JSX.Element {
  const { view, searchQuery, setSearchQuery, changeActiveView } = views
  return (
    <SidebarHeader
      onSearchFocus={() => {}}
      onAddWorkspace={onAddWorkspace}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      onSearchClear={() => setSearchQuery('')}
    >
      <FilterMenu
        views={views.views}
        activeViewId={views.activeViewId}
        counts={rows.viewCounts}
        onSelectView={views.setActiveViewId}
        onChangeView={changeActiveView}
        hideStaleUnavailable={view.filters.staleOnly === true}
        shown={rows.shown}
        total={rows.total}
        onShowAll={views.showAll}
      />
      <DisplayMenu view={view} onChangeView={changeActiveView} />
    </SidebarHeader>
  )
}

/** Keeps what the list is built from loaded and fresh. */
function useSidebarSources({ workspaces, projectsByWorkspaceId, allProjects }: SidebarData): void {
  // Eager-load projects for every workspace that has not been fetched yet.
  // The flat list shows all workspaces at once, so we cannot rely on
  // setActiveWorkspace to trigger loadProjects one at a time.
  const loadProjects = useWorkspaceStore((s) => s.loadProjects)
  useEffect(() => {
    for (const ws of workspaces) {
      if (!projectsByWorkspaceId.has(ws.id)) void loadProjects(ws.id)
    }
  }, [workspaces, projectsByWorkspaceId, loadProjects])

  // Coming back to the window is the cheapest moment to notice that the working
  // trees moved on while you were away.
  const invalidateAllStats = useChangeStatsStore((s) => s.invalidateAll)
  useEffect(() => {
    window.addEventListener('focus', invalidateAllStats)
    return () => window.removeEventListener('focus', invalidateAllStats)
  }, [invalidateAllStats])

  useTrackerLinks(allProjects)
}

/** The sidebar's view model knows nothing about issue trackers; it deals in projects. Each
 * branch's link is loaded here, by project id, and looked up by its row. */
function useTrackerLinks(allProjects: SidebarData['allProjects']): void {
  const { loadLink, subscribe, loadConnections } = useIntegrationsStore(
    useShallow((s) => ({
      loadLink: s.loadLink,
      subscribe: s.subscribe,
      loadConnections: s.loadConnections,
    }))
  )
  useEffect(() => {
    void loadConnections()
    return subscribe()
  }, [loadConnections, subscribe])

  useEffect(() => {
    for (const project of allProjects) void loadLink(project.id)
  }, [allProjects, loadLink])
}

/** A session's own link, keyed by session id, so a terminal row can draw it without the pure
 * branch-rows layer knowing trackers exist (ADR-031). */
function useSessionLinks() {
  const sessionFacts = useSessionFacts()
  const factsBySessionId = useMemo(
    () => new Map(sessionFacts.map((f) => [f.sessionId, f])),
    [sessionFacts]
  )
  const workItems = useMemo(
    () => new Map<string, WorkItem | null>(sessionFacts.map((f) => [f.sessionId, f.workItem])),
    [sessionFacts]
  )
  function remove(sessionId: string): void {
    const facts = factsBySessionId.get(sessionId)
    if (facts) void useSessionRecordsStore.getState().setLink(facts.snapshot, null)
  }
  return { factsBySessionId, workItems, remove }
}

/** Home directory and editor name, from main, so paths and menus read naturally. */
function useMachineFacts() {
  return { homeDir: useHomeDir(), editorName: useEditorName() }
}

interface ContextInput {
  props: UnifiedSidebarProps
  data: SidebarData
  views: SidebarViews
  rows: Rows
  dialogs: ReturnType<typeof useSidebarDialog>
  links: ReturnType<typeof useSessionLinks>
}

/** Everything the rows draw from and act through, gathered once per render. */
function useRowContext({ props, data, views, rows, dialogs, links }: ContextInput): RowContext {
  const { sessionList } = rows
  const actions = useBranchActions({ data, sessionList, onSelectProject: props.onSelectProject })
  const collapse = useSidebarCollapse()
  const machine = useMachineFacts()
  const workspaceTabs = useExtensionRegistry((s) => s.workspaceTabs)
  const { allThreads } = useWorkThreads()
  return {
    ...machine,
    data,
    actions,
    collapse,
    clock: rows.clock,
    workItems: links.workItems,
    openDialog: dialogs.open,
    removeSessionLink: links.remove,
    groupBy: views.view.groupBy,
    reorder: manualReorder(data, views.changeActiveView),
    workspaceTabs: Array.from(workspaceTabs.values()),
    threads: allThreads,
    activeWorkspaceTabId: props.activeWorkspaceTabId,
    onSelectWorkspaceTab: props.onSelectWorkspaceTab,
  }
}

/**
 * Dragging is how the manual order is written. The drag reorders the list as
 * drawn; `mergeReorder` folds that back into the stored list.
 *
 * Committing it also switches the view to Manual: any other sort would
 * recompute the order on the next render and the drag would vanish, which is
 * exactly what it did.
 */
function manualReorder(
  { workspaces, projectsByWorkspaceId, projectById }: SidebarData,
  changeActiveView: SidebarViews['changeActiveView']
): RowContext['reorder'] {
  const store = useWorkspaceStore.getState
  return {
    repos: (drawn: Workspace[]) => {
      void store().reorderWorkspaces(mergeReorder(workspaces, drawn, (w) => w.id).map((w) => w.id))
      changeActiveView({ sortBy: 'manual' })
    },
    branches: (workspaceId: string, rows: BranchRowData[]) => {
      const stored = projectsByWorkspaceId.get(workspaceId) ?? []
      const dragged = rows.flatMap((row) => projectById.get(row.projectId) ?? [])
      const ids = mergeReorder(stored, dragged, (p) => p.id).map((p) => p.id)
      void store().reorderProjects(workspaceId, ids)
      changeActiveView({ sortBy: 'manual' })
    },
  }
}
