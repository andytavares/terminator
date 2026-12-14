import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Folder as FolderIcon,
  FolderInput,
  FolderOutput,
  Pencil,
  SquarePen,
  Trash2,
  Plus,
  Tag as TagIcon,
  X,
} from 'lucide-react'
import { Button, ConfirmDialog, EmptyState, Kbd, Menu, Popover } from '@terminator/extension-ui'
import { loadLibrary, useNotesStore } from '../stores/notes.store'
import { useFilterStore } from '../stores/filter.store'
import {
  ItemEditModal,
  NoteOrDiagramRow,
  type DragProps,
  type EditModalState,
} from './NoteListItems'
import {
  activeTagNamesOf,
  applyDrop,
  buildListModel,
  deleteFolder,
  deleteForGood,
  folderIdOf,
  itemsInFolder,
  moveToFolder,
  noResultsText,
  planDrop,
  renameFolder,
  tagsInUse,
  toggleArchived,
  type DropTarget,
  type ItemRef,
  type ListModel,
  type MixedItem,
} from './noteListModel'
import type { Folder, SearchResult, Tag } from '../db/types'

/** The item a context menu was opened on, and where. */
interface ContextMenuState {
  item: ItemRef
  title: string
  tags: string[]
  isArchived: boolean
  folderId: string | null
  x: number
  y: number
}

interface FolderContextMenuState {
  folderId: string
  folderName: string
  x: number
  y: number
}

/** The list's menus, dialogs and folder state. */
type ListUi = ReturnType<typeof useListUi>

type ListDrag = ReturnType<typeof useListDrag>

/** What the list body needs to render its items. */
interface ListView {
  model: ListModel
  ui: ListUi
  drag: ListDrag
  /** Rows can be dragged only while the list is not a text-search result. */
  canDrag: boolean
}

interface FolderSectionProps {
  folder: Folder
  view: ListView
}

interface TagFilterProps {
  tags: Tag[]
}

interface MenuProps {
  ui: ListUi
}

type DragState = ReturnType<typeof useDragState>

interface RowDragContext {
  model: ListModel
  state: DragState
}

interface MenuItemProps {
  onClick: () => void
  icon: typeof Archive
  danger?: boolean
  children: React.ReactNode
}

export function NoteList(): React.JSX.Element {
  const { notes, diagrams } = useNotesStore()
  const { searchQuery, activeTagIds } = useFilterStore()
  const searchResults = useSearchResults(searchQuery)
  const tags = useMemo(() => tagsInUse(notes, diagrams), [notes, diagrams])
  const activeTagNames = activeTagNamesOf(activeTagIds, tags)
  const model = buildListModel(notes, diagrams, { searchResults, activeTagNames, searchQuery })
  const ui = useListUi()
  const drag = useListDrag(model)
  const view = { model, ui, drag, canDrag: searchResults === null }

  return (
    <div className="notepad-note-list">
      <NoteSearchBox />
      {tags.length !== 0 && <TagFilter tags={tags} />}
      <ListBody view={view} activeTagNames={activeTagNames} />
      <ListFooter />
      <ListOverlays ui={ui} />
    </div>
  )
}

/** Tags are filtered client-side; text search runs over IPC. A newer query supersedes a pending
 *  one, and clearing the query drops the results at once. */
function useSearchResults(searchQuery: string): SearchResult[] | null {
  const [searchResults, setSearchResults] = useState<SearchResult[] | null>(null)
  const [resultsQuery, setResultsQuery] = useState(searchQuery)
  if (resultsQuery !== searchQuery) {
    setResultsQuery(searchQuery)
    if (!searchQuery) setSearchResults(null)
  }
  const searchGenRef = useRef(0)

  useEffect(() => {
    const gen = ++searchGenRef.current
    if (!searchQuery) return
    void window.electronAPI.extensionBridge
      .invoke('terminator.notepad:search.query', { query: searchQuery, includeArchived: true })
      .then((result) => {
        if (gen !== searchGenRef.current) return
        const data = (result as { data?: SearchResult[] }).data
        if (data) setSearchResults(data)
      })
  }, [searchQuery])

  return searchResults
}

function useListUi() {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [folderContextMenu, setFolderContextMenu] = useState<FolderContextMenuState | null>(null)
  const [editModal, setEditModal] = useState<EditModalState | null>(null)
  const [archivedExpanded, setArchivedExpanded] = useState(false)
  const [collapsedFolderIds, setCollapsedFolderIds] = useState<Set<string>>(new Set())
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null)
  const [folderDeletePending, setFolderDeletePending] = useState<string | null>(null)

  const toggleFolder = (id: string, collapsed?: boolean) =>
    setCollapsedFolderIds((prev) => {
      const next = new Set(prev)
      if (collapsed ?? !next.has(id)) next.add(id)
      else next.delete(id)
      return next
    })
  return {
    ...{ contextMenu, setContextMenu, folderContextMenu, setFolderContextMenu },
    ...{ editModal, setEditModal, archivedExpanded, setArchivedExpanded },
    ...{ collapsedFolderIds, toggleFolder, renamingFolderId, setRenamingFolderId },
    ...{ folderDeletePending, setFolderDeletePending },
  }
}

function contextMenuFor(e: React.MouseEvent, entry: MixedItem): ContextMenuState {
  const { item } = entry
  return {
    item: { id: item.id, type: entry.kind },
    title: item.title,
    tags: item.tags ?? [],
    isArchived: !!item.archivedAt,
    folderId: folderIdOf(entry),
    x: e.clientX,
    y: e.clientY,
  }
}

// ── Drag and drop ─────────────────────────────────────────────────

/** The dragged item and the two kinds of drop target. */
function useDragState() {
  const [dragged, setDragged] = useState<ItemRef | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const [folderDropTarget, setFolderDropTarget] = useState<string | null>(null)
  const clearDragState = () => {
    setDragged(null)
    setDropTarget(null)
    setFolderDropTarget(null)
  }
  return {
    ...{ dragged, setDragged, dropTarget, setDropTarget },
    ...{ folderDropTarget, setFolderDropTarget, clearDragState },
  }
}

/** Drop beside an item to reorder, on a folder header to move in, on the list to move out. Rows
 *  and headers stop a handled dragover: the list behind clears every drop target on dragover. */
function useListDrag(model: ListModel) {
  const state = useDragState()
  return {
    state,
    rowDragProps: (item: ItemRef, canDrag: boolean) =>
      rowDragProps(item, canDrag, { model, state }),
    folderDropProps: (folderId: string) => folderDropProps(folderId, state),
    listDropHandlers: listDropHandlers(model, state),
  }
}

/** Moves the dragged item into a folder (or the root, with null), then ends the drag. */
function dropInto(state: DragState, folderId: string | null): void {
  const item = state.dragged
  state.clearDragState()
  if (item) moveToFolder(item, folderId).catch(console.error)
}

function dragOverPosition(target: DropTarget | null, id: string): DragProps['dragOverPosition'] {
  if (!target || target.id !== id) return null
  if (target.before) return 'before'
  return 'after'
}

function rowDragProps(item: ItemRef, canDrag: boolean, ctx: RowDragContext) {
  const { state } = ctx
  if (!canDrag) return undefined
  const props: DragProps = {
    draggable: canDrag,
    dragOverPosition: dragOverPosition(state.dropTarget, item.id),
    onDragStart(e) {
      state.setDragged(item)
      e.dataTransfer.effectAllowed = 'move'
    },
    onDragOver: (e) => markDropBeside(e, item, state),
    onDragLeave: () => state.setDropTarget((prev) => (prev?.id === item.id ? null : prev)),
    onDrop: (e) => dropBeside(e, ctx),
    onDragEnd: state.clearDragState,
  }
  return props
}

/** Marks the drop as before or after the row, by which half the pointer is over. */
function markDropBeside(e: React.DragEvent, item: ItemRef, state: DragState): void {
  e.preventDefault()
  e.stopPropagation()
  e.dataTransfer.dropEffect = 'move'
  const rect = e.currentTarget.getBoundingClientRect()
  const before = e.clientY < rect.top + rect.height / 2
  state.setDropTarget((prev) =>
    prev?.id === item.id && prev.before === before ? prev : { id: item.id, before }
  )
}

function dropBeside(e: React.DragEvent, ctx: RowDragContext): void {
  const { model, state } = ctx
  e.preventDefault()
  e.stopPropagation()
  const { dragged, dropTarget } = state
  const plan = dragged && dropTarget ? planDrop(model, dragged, dropTarget) : null
  state.clearDragState()
  if (dragged && plan) applyDrop(dragged, plan).catch(console.error)
}

function folderDropProps(folderId: string, state: DragState) {
  return {
    isOver: state.folderDropTarget === folderId,
    onDragOver(e: React.DragEvent) {
      if (!state.dragged) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      state.setFolderDropTarget(folderId)
      state.setDropTarget(null)
    },
    onDragLeave: () => state.setFolderDropTarget((prev) => (prev === folderId ? null : prev)),
    onDrop(e: React.DragEvent) {
      e.preventDefault()
      e.stopPropagation()
      dropInto(state, folderId)
    },
  }
}

/** Dropping on the list itself takes an item out of its folder. */
function listDropHandlers(model: ListModel, state: DragState) {
  return {
    onDragOver(e: React.DragEvent) {
      if (!state.dragged) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      state.setDropTarget(null)
      state.setFolderDropTarget(null)
    },
    onDrop(e: React.DragEvent) {
      const { dragged } = state
      if (!dragged) return
      e.preventDefault()
      const entry = model.activeItems.find((en) => en.item.id === dragged.id)
      if (folderIdOf(entry) === null) state.clearDragState()
      else dropInto(state, null)
    },
  }
}

// ── Search and tag filter ─────────────────────────────────────────

function NoteSearchBox(): React.JSX.Element {
  const { searchQuery, setQuery } = useFilterStore()
  return (
    <div className="notepad-note-list__search">
      <input
        type="text"
        className="notepad-search-input"
        placeholder="Search notes…"
        value={searchQuery}
        onChange={(e) => setQuery(e.target.value)}
      />
      <Kbd>⌘⇧F</Kbd>
    </div>
  )
}

function tagButtonLabel(count: number): string {
  if (count === 0) return 'Tags'
  if (count === 1) return '1 tag'
  return String(count) + ' tags'
}

/** The ref wraps the trigger too, so clicking it to close does not reopen. */
function TagFilter({ tags }: TagFilterProps): React.JSX.Element {
  const { activeTagIds, clearTags } = useFilterStore()
  const [open, setOpen] = useState(false)
  return (
    <div className="notepad-tag-filter">
      <Button size="sm" icon={TagIcon} onClick={() => setOpen((v) => !v)}>
        {tagButtonLabel(activeTagIds.length)}
        {activeTagIds.length !== 0 && <ClearTagsButton onClear={clearTags} />}
      </Button>
      {open && (
        <Popover
          label="Filter by tag"
          className="notepad-tag-filter__dropdown"
          onDismiss={() => setOpen(false)}
        >
          <TagOptions tags={tags} />
        </Popover>
      )}
    </div>
  )
}

function ClearTagsButton({ onClear }: { onClear: () => void }): React.JSX.Element {
  return (
    <span
      className="notepad-tag-filter__clear-x"
      role="button"
      onMouseDown={(e) => {
        e.stopPropagation()
        onClear()
      }}
    >
      <X className="tm-icon-sm" />
    </span>
  )
}

/** Active tags first. */
function TagOptions({ tags }: TagFilterProps): React.JSX.Element {
  const { activeTagIds, toggleTag } = useFilterStore()
  const rank = (tag: Tag) => (activeTagIds.includes(tag.id) ? 0 : 1)
  return (
    <>
      {[...tags]
        .sort((a, b) => rank(a) - rank(b))
        .map((tag) => (
          <TagOption
            key={tag.id}
            tag={tag}
            isActive={activeTagIds.includes(tag.id)}
            onToggle={() => toggleTag(tag.id)}
          />
        ))}
    </>
  )
}

function TagOption(props: { tag: Tag; isActive: boolean; onToggle: () => void }) {
  const { tag, isActive, onToggle } = props
  const modifier = isActive ? ' notepad-tag-filter__option--active' : ''
  return (
    <button className={'notepad-tag-filter__option' + modifier} onClick={onToggle}>
      <span className="notepad-tag-filter__check">
        {isActive && <Check className="tm-icon-sm" />}
      </span>
      <span className="notepad-tag-filter__hash">#</span>
      {tag.name}
      <span className="notepad-tag-filter__count">{tag.noteCount}</span>
    </button>
  )
}

// ── List body ─────────────────────────────────────────────────────

function NoNotesYet(): React.JSX.Element {
  const setShowQuickCreate = useNotesStore((s) => s.setShowQuickCreate)
  return (
    <EmptyState
      icon={Pencil}
      heading="No notes yet"
      description="Capture a note from anywhere, even mid-command."
      actions={[{ label: 'New note', tone: 'primary', onSelect: () => setShowQuickCreate(true) }]}
    />
  )
}

function ListBody(props: { view: ListView; activeTagNames: string[] }): React.JSX.Element {
  const { view, activeTagNames } = props
  const { model } = view
  const folders = useNotesStore((s) => s.folders)
  const searchQuery = useFilterStore((s) => s.searchQuery)
  const isEmpty = model.activeItems.length === 0 && model.archivedItems.length === 0
  const showsNothing = isEmpty && (folders.length === 0 || model.isFiltering)

  return (
    <div
      className="notepad-note-list__notes"
      data-testid="notepad-note-list-drop-zone"
      {...view.drag.listDropHandlers}
    >
      {showsNothing && model.isFiltering && (
        <div className="notepad-note-list__no-results">
          {noResultsText(activeTagNames, searchQuery)}
        </div>
      )}
      {showsNothing && !model.isFiltering && <NoNotesYet />}
      {!showsNothing && <ActiveItems view={view} folders={folders} />}
      <ArchivedSection view={view} />
    </div>
  )
}

function ActiveItems(props: { view: ListView; folders: Folder[] }): React.JSX.Element {
  const { view, folders } = props
  return (
    <>
      {!view.model.isFiltering &&
        folders.map((folder) => <FolderSection key={folder.id} folder={folder} view={view} />)}
      {view.model.rootActiveItems.map((entry) => (
        <ListRow key={entry.item.id} entry={entry} view={view} />
      ))}
    </>
  )
}

function ListRow(props: { entry: MixedItem; view: ListView; dimmed?: boolean }) {
  const { entry, view, dimmed } = props
  const item = { id: entry.item.id, type: entry.kind }
  return (
    <NoteOrDiagramRow
      entry={entry}
      onContextMenu={(e, en) => view.ui.setContextMenu(contextMenuFor(e, en))}
      dimmed={dimmed}
      dragProps={dimmed ? undefined : view.drag.rowDragProps(item, view.canDrag)}
    />
  )
}

function FolderSection({ folder, view }: FolderSectionProps): React.JSX.Element {
  const { ui, drag } = view
  const folderItems = itemsInFolder(view.model, folder.id)
  const isCollapsed = ui.collapsedFolderIds.has(folder.id)
  const folderDrop = drag.folderDropProps(folder.id)
  const dropModifier = folderDrop.isOver ? ' notepad-folder-header--drop-target' : ''

  return (
    <div className="notepad-folder-section" role="group" aria-label={folder.name}>
      <div
        className={'notepad-folder-header' + dropModifier}
        data-testid="notepad-folder-header"
        onContextMenu={(e) => {
          e.preventDefault()
          const { clientX: x, clientY: y } = e
          ui.setFolderContextMenu({ folderId: folder.id, folderName: folder.name, x, y })
        }}
        onDragOver={folderDrop.onDragOver}
        onDragLeave={folderDrop.onDragLeave}
        onDrop={folderDrop.onDrop}
      >
        <FolderToggle folder={folder} view={view} count={folderItems.length} />
      </div>
      {!isCollapsed && <FolderItems items={folderItems} view={view} />}
    </div>
  )
}

function FolderItems(props: { items: MixedItem[]; view: ListView }): React.JSX.Element {
  const { items, view } = props
  return (
    <div className="notepad-folder-items">
      {items.map((entry) => (
        <ListRow key={entry.item.id} entry={entry} view={view} />
      ))}
    </div>
  )
}

function FolderToggle(props: FolderSectionProps & { count: number }): React.JSX.Element {
  const { folder, view, count } = props
  const { ui } = view
  const isCollapsed = ui.collapsedFolderIds.has(folder.id)
  const Chevron = isCollapsed ? ChevronRight : ChevronDown
  const label = (isCollapsed ? 'Expand ' : 'Collapse ') + folder.name
  return (
    <button
      aria-label={label}
      className="notepad-folder-header__toggle"
      onClick={() => ui.toggleFolder(folder.id)}
    >
      <Chevron className="tm-icon-sm" />
      <FolderIcon className="notepad-folder-header__icon tm-icon-sm" />
      {ui.renamingFolderId === folder.id ? (
        <FolderRenameInput folder={folder} ui={ui} />
      ) : (
        <span className="notepad-folder-header__name">{folder.name}</span>
      )}
      <span className="notepad-folder-header__count">{count}</span>
    </button>
  )
}

function FolderRenameInput({ folder, ui }: { folder: Folder; ui: ListUi }): React.JSX.Element {
  const commitFolderRename = async (value: string) => {
    await renameFolder(folder.id, value || folder.name)
    ui.setRenamingFolderId(null)
    await loadLibrary()
  }
  return (
    <input
      className="notepad-folder-header__rename-input"
      autoFocus={true}
      defaultValue={folder.name}
      onBlur={(e) => void commitFolderRename(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') void commitFolderRename(e.currentTarget.value)
        if (e.key === 'Escape') ui.setRenamingFolderId(null)
      }}
      onClick={(e) => e.stopPropagation()}
    />
  )
}

function ArchivedSection({ view }: { view: ListView }): React.JSX.Element | null {
  const { archivedItems } = view.model
  const { archivedExpanded, setArchivedExpanded } = view.ui
  if (archivedItems.length === 0) return null
  const Chevron = archivedExpanded ? ChevronDown : ChevronRight
  return (
    <>
      <button
        aria-expanded={archivedExpanded}
        type="button"
        className="notepad-archived-toggle"
        onClick={() => setArchivedExpanded((v) => !v)}
      >
        <Chevron aria-hidden="true" className="tm-icon-sm" />
        Archived ({archivedItems.length})
      </button>
      {archivedExpanded &&
        archivedItems.map((entry) => (
          <ListRow key={entry.item.id} entry={entry} view={view} dimmed={true} />
        ))}
    </>
  )
}

function ListFooter(): React.JSX.Element {
  const setShowQuickCreate = useNotesStore((s) => s.setShowQuickCreate)
  return (
    <div className="notepad-note-list__footer">
      <Button
        variant="ghost"
        size="sm"
        icon={Download}
        onClick={() => window.dispatchEvent(new CustomEvent('notepad:openExport'))}
      >
        Export
      </Button>
      <Button variant="primary" size="sm" icon={Plus} onClick={() => setShowQuickCreate(true)}>
        New <Kbd>⌘⇧N</Kbd>
      </Button>
    </div>
  )
}

// ── Menus and dialogs ─────────────────────────────────────────────

function ListOverlays({ ui }: { ui: ListUi }): React.JSX.Element {
  const { folderDeletePending } = ui

  return (
    <>
      {ui.contextMenu && <ItemContextMenu ui={ui} />}
      {ui.folderContextMenu && <FolderContextMenu ui={ui} />}
      {ui.editModal && (
        <ItemEditModal
          state={ui.editModal}
          onClose={() => ui.setEditModal(null)}
          onSaved={() => void loadLibrary()}
        />
      )}
      {folderDeletePending && <FolderDeleteConfirm ui={ui} folderId={folderDeletePending} />}
    </>
  )
}

function FolderDeleteConfirm(props: { ui: ListUi; folderId: string }): React.JSX.Element {
  const { ui, folderId } = props
  return (
    <ConfirmDialog
      title="Delete folder?"
      description="Notes and diagrams inside will be moved to the root."
      confirmLabel="Delete"
      danger={true}
      onConfirm={() => {
        ui.setFolderDeletePending(null)
        ui.toggleFolder(folderId, false)
        void deleteFolder(folderId)
      }}
      onClose={() => ui.setFolderDeletePending(null)}
    />
  )
}

function MenuItem({ onClick, icon: Icon, danger, children }: MenuItemProps): React.JSX.Element {
  const modifier = danger ? ' notepad-context-menu__item--danger' : ''
  return (
    <button
      type="button"
      role="menuitem"
      className={'notepad-context-menu__item' + modifier}
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
      {children}
    </button>
  )
}

/** Closes the item menu, then acts on the item it was opened on. */
function itemMenuAction(ui: ListUi, action: (menu: ContextMenuState) => void) {
  return () => {
    const menu = ui.contextMenu
    ui.setContextMenu(null)
    if (menu) action(menu)
  }
}

function ItemContextMenu({ ui }: MenuProps): React.JSX.Element | null {
  const menu = ui.contextMenu
  if (!menu) return null
  const editItem = ({ item, title, tags }: ContextMenuState) =>
    ui.setEditModal({ itemId: item.id, itemType: item.type, title, tags })
  return (
    <Menu
      label="Item actions"
      className="notepad-context-menu"
      at={{ x: menu.x, y: menu.y }}
      onDismiss={() => ui.setContextMenu(null)}
    >
      <MenuItem icon={SquarePen} onClick={itemMenuAction(ui, editItem)}>
        Edit title &amp; tags
      </MenuItem>
      <ArchiveItems ui={ui} isArchived={menu.isArchived} />
      {!menu.isArchived && <FolderMoves ui={ui} menu={menu} />}
    </Menu>
  )
}

/** Archive or restore, and for an archived item, delete for good. */
function ArchiveItems(props: { ui: ListUi; isArchived: boolean }): React.JSX.Element {
  const { ui, isArchived } = props
  return (
    <>
      <MenuItem
        icon={isArchived ? ArchiveRestore : Archive}
        onClick={itemMenuAction(ui, (m) => void toggleArchived(m.item, m.isArchived))}
      >
        {isArchived ? 'Restore' : 'Archive'}
      </MenuItem>
      {isArchived && (
        <MenuItem
          icon={Trash2}
          danger={true}
          onClick={itemMenuAction(ui, (m) => void deleteForGood(m.item, true))}
        >
          Delete
        </MenuItem>
      )}
    </>
  )
}

function FolderContextMenu({ ui }: MenuProps): React.JSX.Element | null {
  const menu = ui.folderContextMenu
  if (!menu) return null
  const closeMenuThen = (then: () => void) => () => {
    ui.setFolderContextMenu(null)
    then()
  }
  return (
    <Menu
      label="Folder actions"
      className="notepad-context-menu"
      at={{ x: menu.x, y: menu.y }}
      onDismiss={() => ui.setFolderContextMenu(null)}
    >
      <MenuItem icon={Pencil} onClick={closeMenuThen(() => ui.setRenamingFolderId(menu.folderId))}>
        Rename
      </MenuItem>
      <MenuItem
        icon={Trash2}
        danger={true}
        onClick={closeMenuThen(() => ui.setFolderDeletePending(menu.folderId))}
      >
        Delete folder
      </MenuItem>
    </Menu>
  )
}

function FolderMoves(props: { ui: ListUi; menu: ContextMenuState }): React.JSX.Element | null {
  const { ui, menu } = props
  const folders = useNotesStore((s) => s.folders)
  if (folders.length === 0) return null
  const moveItemTo = (folderId: string | null) =>
    itemMenuAction(ui, (m) => void moveToFolder(m.item, folderId))
  const inFolder = menu.folderId !== null
  return (
    <>
      <div className="notepad-context-menu__separator" />
      {inFolder && (
        <MenuItem icon={FolderOutput} onClick={moveItemTo(null)}>
          Remove from folder
        </MenuItem>
      )}
      {folders
        .filter((f) => f.id !== menu.folderId)
        .map((f) => (
          <MenuItem key={f.id} icon={FolderInput} onClick={moveItemTo(f.id)}>
            Move to {f.name}
          </MenuItem>
        ))}
    </>
  )
}
