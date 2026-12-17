import React, { useState } from 'react'
import {
  AppWindow,
  ChevronRight,
  Ellipsis,
  GitBranch,
  ListFilter,
  Plus,
  Settings,
} from 'lucide-react'
import { Button, IconButton } from '@terminator/extension-ui'
import { useExtensionRegistry } from '../../extensions/registry'
import { readStoredJson, writeStoredJson } from '../../home/local-storage'
import { useSettingsPanel } from '../../stores/settings-panel.store'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { useDragReorder, type DragItemProps } from '../../hooks/useDragReorder'
import type { WorkThread } from '../../home/work-threads'
import { askingLaneOf } from '../../home/ask-threads'
import { StateGlyph } from '../home/StateGlyph'
import { ContextMenu, type ContextMenuItem } from '../ContextMenu'
import { filterInbox, useInboxFilter } from './inbox'
import type { Repo, SelectWorkspaceTab } from './InboxControls'
import { afterClosing, useRowMenu } from './row-events'
import type { SidebarDialog } from './SidebarDialogs'
import { useEditorName, workspaceDialogActions, workspaceMenuItems } from './workspace-menu'

const FOLD_KEY = 'terminator.sidebar.inbox-workspaces-open'

interface WorkspacesProps {
  repos: readonly Repo[]
  /** The unsettled work, which each workspace's count and marker are drawn from. */
  threads: readonly WorkThread[]
  openDialog: (dialog: SidebarDialog) => void
  onSelectWorkspaceTab: SelectWorkspaceTab
}

/** "Workspaces N", folded until opened: one row per workspace, with the actions the tree's rows
 * have. With no workspace it says how to add one. */
export function InboxWorkspaces(props: WorkspacesProps): React.JSX.Element {
  const { repos, openDialog } = props
  const [open, setOpen] = useState(() => readStoredJson(FOLD_KEY, false))
  const loaded = useWorkspaceStore((s) => s.workspacesLoaded)
  if (repos.length === 0) return loaded ? <NoWorkspaces openDialog={openDialog} /> : <></>
  const toggle = (): void => {
    writeStoredJson(FOLD_KEY, !open)
    setOpen(!open)
  }
  return (
    <section className="inbox__workspaces">
      <WorkspacesHead count={repos.length} open={open} onToggle={toggle} openDialog={openDialog} />
      {open && <WorkspaceRows {...props} />}
    </section>
  )
}

interface HeadProps extends Pick<WorkspacesProps, 'openDialog'> {
  count: number
  open: boolean
  onToggle: () => void
}

/** The fold toggle with the workspace count, and the + that adds a workspace. */
function WorkspacesHead({ count, open, onToggle, openDialog }: HeadProps): React.JSX.Element {
  return (
    <div className="inbox__workspaces-head">
      <button
        type="button"
        className="inbox__settled-toggle"
        aria-expanded={open}
        onClick={onToggle}
      >
        <ChevronRight aria-hidden="true" className={open ? 'inbox__chevron--open' : undefined} />
        Workspaces <span>{count}</span>
      </button>
      <IconButton
        size="sm"
        icon={Plus}
        label="New workspace"
        onClick={() => openDialog({ kind: 'create-workspace' })}
      />
    </div>
  )
}

function NoWorkspaces({ openDialog }: Pick<WorkspacesProps, 'openDialog'>): React.JSX.Element {
  return (
    <div className="inbox__empty">
      <p>No workspaces yet. Add a folder to start work in it.</p>
      <Button variant="primary" onClick={() => openDialog({ kind: 'create-workspace' })}>
        Add workspace
      </Button>
    </div>
  )
}

function WorkspaceRows(props: WorkspacesProps): React.JSX.Element {
  const editorName = useEditorName()
  const { dragOverIndex, getItemProps } = useDragReorder([...props.repos], (reordered) =>
    useWorkspaceStore.getState().reorderWorkspaces(reordered.map((repo) => repo.id))
  )
  return (
    <ul className="inbox__workspace-list" aria-label="Workspaces">
      {props.repos.map((repo, index) => (
        <WorkspaceRow
          key={repo.id}
          repo={repo}
          editorName={editorName}
          dragProps={getItemProps(index)}
          dragOver={dragOverIndex === index}
          {...props}
        />
      ))}
    </ul>
  )
}

interface RowProps extends WorkspacesProps {
  repo: Repo
  editorName: string | undefined
  dragProps: DragItemProps
  dragOver: boolean
}

function WorkspaceRow(props: RowProps): React.JSX.Element {
  const { repo, dragProps, dragOver } = props
  const { filter, setFilter } = useInboxFilter()
  const { menu, openMenu, closeMenu } = useRowMenu()
  const filtered = filter.repoRoot === repo.root
  const toggleFilter = (): void => setFilter({ ...filter, repoRoot: filtered ? null : repo.root })
  return (
    <li
      {...dragProps}
      className={`inbox__workspace${dragOver ? ' inbox__workspace--dnd-over' : ''}`}
      style={{ ['--ws-color' as string]: repo.color }}
      aria-label={repo.name}
      onContextMenu={openMenu}
    >
      <WorkspaceButton {...props} filtered={filtered} onClick={toggleFilter} />
      <RowActions name={repo.name} onOpen={openMenu} />
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onDismiss={closeMenu}
          items={rowMenuItems(props, { filtered, toggleFilter }, closeMenu)}
          title={repo.name}
        />
      )}
    </li>
  )
}

/** The button that opens the row's menu, shown on hover in space the row reserves. */
function RowActions({ name, onOpen }: { name: string; onOpen: (e: React.MouseEvent) => void }) {
  return (
    <span className="inbox__workspace-hover">
      <IconButton size="sm" icon={Ellipsis} label={`Actions for ${name}`} onClick={onOpen} />
    </span>
  )
}

interface ButtonProps extends Pick<RowProps, 'repo' | 'threads'> {
  filtered: boolean
  onClick: () => void
}

/** The swatch, name, the needs-you marker and the count; a click filters the Inbox to it. Only the
 *  repo whose lane asks gets the marker, not every repo the asking work touches. */
function WorkspaceButton({ repo, threads, filtered, onClick }: ButtonProps): React.JSX.Element {
  const here = filterInbox(threads, { text: '', repoRoot: repo.root })
  return (
    <button
      type="button"
      className="inbox__workspace-open"
      aria-current={filtered ? 'true' : undefined}
      onClick={onClick}
    >
      <span className="inbox__workspace-swatch" aria-hidden="true" />
      <span className="inbox__workspace-name">{repo.name}</span>
      <WorkspaceState here={here} root={repo.root} />
      {here.length > 0 && <span className="inbox__workspace-count">{here.length}</span>}
    </button>
  )
}

/** The needs-you marker, else "running" while work runs here; an idle workspace says nothing. */
function WorkspaceState({ here, root }: { here: WorkThread[]; root: string }) {
  if (here.some((t) => asksIn(t, root))) return <NeedsYouMarker />
  if (!runsIn(here, root)) return null
  return <span className="inbox__workspace-state">running</span>
}

/** Whether a lane of this repo is the one that asks. An ask no lane claims, such as an
 *  extension's, goes to the lane `askingLaneOf` picks. */
function asksIn(thread: WorkThread, root: string): boolean {
  if (thread.state !== 'needs-you') return false
  const asking = thread.lanes.filter((lane) => lane.state === 'needs-you')
  if (asking.length > 0) return asking.some((lane) => lane.repoRoot === root)
  return askingLaneOf(thread)?.repoRoot === root
}

function runsIn(threads: readonly WorkThread[], root: string): boolean {
  return threads.some((t) =>
    t.lanes.some((lane) => lane.repoRoot === root && lane.state === 'running')
  )
}

function NeedsYouMarker(): React.JSX.Element {
  return (
    <span className="inbox__workspace-needs-you" role="img" aria-label="A branch here needs you">
      <StateGlyph state="needs-you" />
    </span>
  )
}

/** Filter, New branch and Open in editor; then the extensions' tabs; then settings, Edit, Remove. */
function rowMenuItems(
  { repo, editorName, openDialog, onSelectWorkspaceTab }: RowProps,
  { filtered, toggleFilter }: { filtered: boolean; toggleFilter: () => void },
  closeMenu: () => void
): ContextMenuItem[] {
  const workspace = useWorkspaceStore.getState().workspaces.find((w) => w.id === repo.id)
  if (!workspace) return []
  const handlers = workspaceDialogActions(workspace, openDialog)
  const { open, manage } = workspaceMenuItems({ ...handlers, editorName }, closeMenu)
  const tabs = workspaceTabItems(workspace.id, onSelectWorkspaceTab)
  const settings = {
    label: 'Workspace settings',
    icon: Settings,
    onSelect: () => useSettingsPanel.getState().open('workspace', workspace.id),
  }
  return [
    {
      label: filtered ? 'Show all workspaces' : `Filter to ${repo.name}`,
      icon: ListFilter,
      onSelect: toggleFilter,
    },
    { label: 'New branch', icon: GitBranch, onSelect: handlers.onAddBranch },
    ...open,
    ...setApart(tabs),
    ...setApart([settings, ...manage]),
  ].map((item) => ({ ...item, onSelect: afterClosing(closeMenu, item.onSelect) }))
}

/** One item per extension tab a workspace offers. */
function workspaceTabItems(
  workspaceId: string,
  onSelectWorkspaceTab: RowProps['onSelectWorkspaceTab']
): ContextMenuItem[] {
  return [...useExtensionRegistry.getState().workspaceTabs.values()].map((tab) => ({
    label: tab.label,
    icon: AppWindow,
    onSelect: () => onSelectWorkspaceTab(workspaceId, tab.id),
  }))
}

/** The items, with a separator above the first. */
function setApart(items: ContextMenuItem[]): ContextMenuItem[] {
  return items.map((item, index) => (index === 0 ? { ...item, separatorBefore: true } : item))
}
