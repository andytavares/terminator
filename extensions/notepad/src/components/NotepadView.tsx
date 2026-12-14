import './notepad.css'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { CloudCheck, FileText, ListTree, MessageSquare, NotebookPen } from 'lucide-react'
import {
  EmptyState,
  IconButton,
  Kbd,
  SegmentedControl,
  type SegmentedOption,
} from '@terminator/extension-ui'
import { loadLibrary, useNotesStore } from '../stores/notes.store'
import { useEditorStore } from '../stores/editor.store'
import { useCommentsStore } from '../stores/comments.store'
import { NoteList } from './NoteList'
import { NoteOutline } from './NoteOutline'
import { DiagramView } from './DiagramView'
import { ExportDialog } from './ExportDialog'
import { SearchOverlay } from './SearchOverlay'
import { NoteEditor, applyExternalDoc, scrollToPosition } from '../editor/NoteEditor'
import { ORIGIN_ID, onForeignNoteChange } from '../editor/noteSync'
import { reanchorAfterSave, reanchorComments, schedulePersist } from './noteComments'
import { useNotepadSettings, useNotepadSettingsStore } from '../stores/settings.store'
import {
  CommentColumn,
  EditorCommentOverlays,
  applyStoredAnchors,
  hoveredAnchor,
  useCommentCards,
  useCommentAnchors,
  useCommentHover,
  useMarginScrollSync,
  type ViewRef,
} from './noteSurface'
import type { EditorView } from '@codemirror/view'
import type { Comment, NoteListItem } from '../db/types'
import { noteTitle } from '../db/note-title'
import { notePreview } from '../db/plain-text'

type TimerRef = React.MutableRefObject<ReturnType<typeof setTimeout> | null>

/** Which of the panel's optional surfaces are showing. */
type PanelToggles = ReturnType<typeof usePanelToggles>

async function importNotes(onDone: () => void): Promise<void> {
  const result = await window.electronAPI.extensionBridge.invoke(
    'terminator.notepad:export.pickFolder',
    {}
  )
  const folder = (result as { data: string | null }).data
  if (!folder) return
  await window.electronAPI.extensionBridge
    .invoke('terminator.notepad:import.run', { folder })
    .catch(console.error)
  onDone()
}

async function reloadNoteList(): Promise<void> {
  const result = await window.electronAPI.extensionBridge.invoke('terminator.notepad:notes.list', {
    includeArchived: true,
  })
  const data = (result as { data?: NoteListItem[] }).data
  if (Array.isArray(data)) useNotesStore.getState().setNotes(data)
}

export function NotepadView(): React.JSX.Element {
  const toggles = usePanelToggles()
  useNotepadSettings()
  const { selectedNoteId, selectedDiagramId, notes, diagrams } = useNotesStore()
  // The session outlives the editor pane: it flushes an edit when a diagram is
  // opened and keeps cached bodies current while none is showing.
  const session = useNoteSession(selectedNoteId)
  useNotepadShortcuts(toggles)
  useListsAndSelectionPush()

  const search = toggles.showSearch && (
    <SearchOverlay onClose={() => toggles.setShowSearch(false)} />
  )
  if (notes.length === 0 && diagrams.length === 0) {
    return <EmptyNotepad search={search} />
  }

  if (selectedDiagramId) return <DiagramWorkspace search={search} diagramId={selectedDiagramId} />
  return <NoteWorkspace toggles={toggles} search={search} session={session} />
}

/** A selected diagram's canvas, in place of the editor pane. */
function DiagramWorkspace(props: { search: React.ReactNode; diagramId: string }) {
  const { search, diagramId } = props
  return (
    <div className="notepad-view">
      {search}
      <div className="notepad-view__sidebar">
        <NoteList />
      </div>
      <div className="notepad-view__editor notepad-view__editor--diagram">
        <DiagramView key={diagramId} diagramId={diagramId} />
      </div>
    </div>
  )
}

function usePanelToggles() {
  const [showExport, setShowExport] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [showComments, setShowComments] = useState(true)
  const [showOutline, setShowOutline] = useState(true)
  const [readingMode, setReadingMode] = useState(false)
  return {
    ...{ showExport, setShowExport, showSearch, setShowSearch },
    ...{ showComments, setShowComments, showOutline, setShowOutline, readingMode, setReadingMode },
  }
}

type KeyHint = [caps: string[], action: string]

const NO_NOTE_KEYS: KeyHint[] = [
  [['⌘⇧N'], 'New note'],
  [['⌘⇧F'], 'Search every note'],
  [['↑', '↓'], 'Move through the list'],
]

const EMPTY_NOTEPAD_KEYS: KeyHint[] = [
  [['⌘⇧N'], 'New note from any screen'],
  [['⌘⇧F'], 'Search notes'],
  [['⌘⌥M'], 'Show comments'],
]

/** A row of key caps and what each does, under an empty state. */
function KeyHints({ keys }: { keys: KeyHint[] }): React.JSX.Element {
  return (
    <span className="notepad-view__keys">
      {keys.map(([caps, action]) => (
        <span key={action} className="notepad-view__key">
          {caps.map((cap) => (
            <Kbd key={cap}>{cap}</Kbd>
          ))}
          <span>{action}</span>
        </span>
      ))}
    </span>
  )
}

function NoNoteOpen(): React.JSX.Element {
  const setShowQuickCreate = useNotesStore((s) => s.setShowQuickCreate)
  return (
    <EmptyState
      icon={FileText}
      heading="Pick a note, or start one"
      description="Your notes are listed on the left."
      actions={[{ label: 'New note', shortcut: '⌘⇧N', onSelect: () => setShowQuickCreate(true) }]}
      hint={<KeyHints keys={NO_NOTE_KEYS} />}
    />
  )
}

function EmptyNotepad({ search }: { search: React.ReactNode }): React.JSX.Element {
  const setShowQuickCreate = useNotesStore((s) => s.setShowQuickCreate)
  return (
    <div className="notepad-view notepad-view--empty-screen">
      {search}
      <EmptyState
        icon={NotebookPen}
        heading="No notes yet"
        description="Capture a note from anywhere, even mid-command."
        actions={[
          {
            label: 'New note',
            tone: 'primary',
            shortcut: '⌘⇧N',
            onSelect: () => setShowQuickCreate(true),
          },
          {
            label: 'Import a folder…',
            onSelect: () => void importNotes(() => void reloadNoteList()),
          },
        ]}
        hint={<KeyHints keys={EMPTY_NOTEPAD_KEYS} />}
      />
    </div>
  )
}

/** Cmd+Alt+M toggles the comment margin and Cmd+Shift+F opens search, only while this view is
 *  focused. Matched on e.code, not e.key: macOS Option+M types 'µ'. Why not globalShortcut, and
 *  why the chord must stay: README.md, "Why the editor behaves as it does". */
function useNotepadShortcuts(toggles: PanelToggles): void {
  const { setShowComments, setReadingMode, setShowExport, setShowSearch } = toggles
  useEffect(() => {
    const handlers: Record<string, () => void> = {
      'notepad:toggleComments': () => setShowComments((v) => !v),
      'notepad:toggleEditorMode': () => setReadingMode((v) => !v),
      'notepad:openExport': () => setShowExport(true),
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const action = shortcutAction(e)
      if (!action) return
      e.preventDefault()
      if (action === 'comments') handlers['notepad:toggleComments']()
      else setShowSearch(true)
    }
    for (const name of Object.keys(handlers)) window.addEventListener(name, handlers[name])
    document.addEventListener('keydown', onKeyDown)
    return () => {
      for (const name of Object.keys(handlers)) window.removeEventListener(name, handlers[name])
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [setShowComments, setReadingMode, setShowExport, setShowSearch])
}

function shortcutAction(e: KeyboardEvent): 'comments' | 'search' | null {
  const mod = e.metaKey || e.ctrlKey
  if (mod && e.altKey && e.code === 'KeyM') return 'comments'
  // With Shift held, Control reports the capital letter
  // (https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/key).
  if (mod && e.shiftKey && e.key.toLowerCase() === 'f') return 'search'
  return null
}

/** Loads the lists on mount; the open-in-window push selects its note. The main process activates
 *  the tab: a call to the core registry from here reached a bundled copy and moved nothing. */
function useListsAndSelectionPush(): void {
  useEffect(() => {
    void loadLibrary()
  }, [])
  useEffect(() => {
    return window.electronAPI.extensionBridge.on(
      'terminator.notepad:selectNote',
      (data: unknown) => {
        const id = (data as { id?: string })?.id
        if (id) useNotesStore.getState().setSelected(id)
      }
    )
  }, [])
}

interface NoteWorkspaceProps {
  toggles: PanelToggles
  search: React.ReactNode
  session: NoteSession
}

/** The sidebar, the open note's editor, and its outline and comment rail. */
function NoteWorkspace({ toggles, search, session }: NoteWorkspaceProps) {
  const { selectedNoteId } = session
  return (
    <div className="notepad-view">
      {search}
      <div className="notepad-view__sidebar">
        <NoteList />
      </div>
      <div className="notepad-view__editor">
        {selectedNoteId && <NotepadToolbar toggles={toggles} noteId={selectedNoteId} />}
        {toggles.showExport && (
          <ExportDialog
            onClose={() => toggles.setShowExport(false)}
            noteId={selectedNoteId ?? undefined}
          />
        )}
        {selectedNoteId ? (
          <NoteEditorPane session={session} readingMode={toggles.readingMode} />
        ) : (
          <NoNoteOpen />
        )}
      </div>
      <NotepadRail session={session} toggles={toggles} />
    </div>
  )
}

/** The open note's editor state: its body, autosave, comments and their layout. */
function useNoteSession(selectedNoteId: string | null) {
  const comments = useCommentsStore((s) => s.comments)
  const editorViewRef: ViewRef = useRef<EditorView | null>(null)
  const commentPanelRef = useRef<HTMLDivElement>(null)
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activeIdRef = useRef<string | null>(null)
  const draft = useCommentAnchors()
  const hover = useCommentHover()
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null)

  const cards = useCommentCards(editorViewRef, comments, { noteId: selectedNoteId })
  useMarginScrollSync(editorViewRef, commentPanelRef, selectedNoteId)
  const loadedNoteId = useOpenNote(selectedNoteId, autosaveTimerRef, activeIdRef)
  useForeignNoteAdoption(activeIdRef, editorViewRef)
  const scheduleAutosave = useAutosave(selectedNoteId, autosaveTimerRef)

  return {
    ...{ selectedNoteId, loadedNoteId, editorViewRef, commentPanelRef, scheduleAutosave },
    ...{ draft, hover, activeCommentId, setActiveCommentId, ...cards },
  }
}

type NoteSession = ReturnType<typeof useNoteSession>

/** Loads the selected note's body and comments, and flushes an unsaved edit on leaving a note.
 *  Resolves to the id of the note whose body is in the editor. */
function useOpenNote(noteId: string | null, autosaveTimerRef: TimerRef, activeIdRef: IdRef) {
  const [loadedNoteId, setLoadedNoteId] = useState<string | null>(null)
  const anchorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!noteId) return
    activeIdRef.current = noteId
    // Clear stale comments immediately so the previous note's anchors don't
    // get applied to the newly mounted editor before the new note loads.
    useCommentsStore.getState().setComments([])
    loadNoteAndComments(noteId, { activeIdRef, anchorTimerRef, onLoaded: setLoadedNoteId }).catch(
      (err) => console.error('[notepad] Failed to load note', err)
    )
    return () => flushUnsavedNote(noteId, autosaveTimerRef)
  }, [noteId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    return () => clearTimers([autosaveTimerRef, anchorTimerRef])
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return loadedNoteId
}

type IdRef = React.MutableRefObject<string | null>

/** Where a note load records what it opened. */
interface NoteLoad {
  activeIdRef: IdRef
  anchorTimerRef: TimerRef
  onLoaded: (noteId: string) => void
}

/** Reads the body from the in-session cache when there is one, so a cleanup flush cannot race
 *  this read, then re-anchors the comments to it. Does nothing once another note is open. */
async function loadNoteAndComments(noteId: string, load: NoteLoad): Promise<void> {
  const { activeIdRef, anchorTimerRef } = load
  const cachedBody = useNotesStore.getState().bodyCache[noteId]
  const [note, commentsResult] = await Promise.all([
    readNoteBody(noteId, cachedBody),
    window.electronAPI.extensionBridge.invoke('terminator.notepad:comments.list', {
      noteId,
      includeResolved: true,
    }),
  ])

  if (!note || activeIdRef.current !== noteId) return
  // Populate the cache on first DB fetch so future navigate-backs skip the round-trip
  if (cachedBody === undefined) useNotesStore.getState().setBodyCache(noteId, note.body)
  useEditorStore.getState().setActiveNote(noteId, note.body)
  load.onLoaded(noteId)

  const reanchored = reanchorComments(
    (commentsResult as { data?: Comment[] }).data ?? [],
    note.body
  )
  useCommentsStore.getState().setComments(reanchored.comments)
  schedulePersist(anchorTimerRef, reanchored)
}

async function readNoteBody(noteId: string, cachedBody: string | undefined) {
  if (cachedBody !== undefined) return { body: cachedBody }
  const result = await window.electronAPI.extensionBridge.invoke('terminator.notepad:notes.get', {
    id: noteId,
  })
  return (result as { data?: { body: string } }).data
}

/** Stops the pending timers, as the view goes away. */
function clearTimers(timers: TimerRef[]): void {
  for (const timer of timers) if (timer.current) clearTimeout(timer.current)
}

/** Checks isDirty, not the timer: a fired timer whose save is in flight or failed is null while
 *  the edit is unsaved. The body is cached so navigating back never reads stale DB data. */
function flushUnsavedNote(noteId: string, autosaveTimerRef: TimerRef): void {
  const { bodyDraft, isDirty } = useEditorStore.getState()
  if (autosaveTimerRef.current) {
    clearTimeout(autosaveTimerRef.current)
    autosaveTimerRef.current = null
  }
  if (!isDirty) return
  useNotesStore.getState().setBodyCache(noteId, bodyDraft)
  const n = useNotesStore.getState().notes.find((x) => x.id === noteId)
  window.electronAPI.extensionBridge
    .invoke('terminator.notepad:notes.autosave', {
      id: noteId,
      title: noteTitle(bodyDraft),
      body: bodyDraft,
      tags: n?.tags ?? [],
      originId: ORIGIN_ID,
    })
    .catch((err) => console.error('[notepad] flush autosave failed', err))
}

/** Adopts bodies another surface saved, so the panel never serves or re-saves a stale copy. A
 *  local edit in flight is newer, so it is left alone: its own save wins and re-broadcasts. */
function useForeignNoteAdoption(activeIdRef: IdRef, editorViewRef: ViewRef): void {
  useEffect(() => {
    return onForeignNoteChange((event) => {
      const notesStore = useNotesStore.getState()
      notesStore.setBodyCache(event.id, event.body)
      notesStore.patchNote(event.id, {
        title: event.title,
        updatedAt: event.updatedAt,
        bodyPreview: notePreview(event.body),
        tags: event.tags,
      })
      if (event.id !== activeIdRef.current) return
      if (useEditorStore.getState().isDirty) return
      applyExternalDoc(editorViewRef.current, event.body)
      useEditorStore.getState().setActiveNote(event.id, event.body)
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Saves an edit once typing pauses. */
function useAutosave(noteId: string | null, autosaveTimerRef: TimerRef) {
  return useCallback(
    (newBody: string) => {
      if (!noteId) return
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current)
      autosaveTimerRef.current = setTimeout(
        () => void saveNoteAndSync(noteId, newBody),
        useNotepadSettingsStore.getState().autosaveMs
      )
    },
    [noteId] // eslint-disable-line react-hooks/exhaustive-deps
  )
}

/** Saves the body, then keeps the sidebar and body cache in step and re-anchors comments. */
async function saveNoteAndSync(noteId: string, body: string): Promise<void> {
  const editor = useEditorStore.getState()
  editor.markSaving()
  const note = useNotesStore.getState().notes.find((n) => n.id === noteId)
  const derivedTitle = noteTitle(body)
  try {
    const saved = await window.electronAPI.extensionBridge.invoke(
      'terminator.notepad:notes.autosave',
      { id: noteId, title: derivedTitle, body, tags: note?.tags ?? [], originId: ORIGIN_ID }
    )
    editor.markSaved()
    const notesStore = useNotesStore.getState()
    notesStore.patchNote(noteId, {
      // A title set by hand is kept by the save, so the stored one is shown.
      title: (saved as { data?: { title?: string } }).data?.title ?? derivedTitle,
      updatedAt: new Date().toISOString(),
      bodyPreview: notePreview(body),
    })
    notesStore.setBodyCache(noteId, body)
    await reanchorAfterSave(useEditorStore.getState().bodyDraft)
  } catch (err) {
    console.error('[notepad] Autosave failed', err)
    editor.markError()
  }
}

function saveStatusLabel(isDirty: boolean, saveStatus: string): string {
  if (isDirty) return 'Unsaved'
  if (saveStatus === 'saving') return 'Saving…'
  if (saveStatus === 'saved') return 'Saved'
  if (saveStatus === 'error') return 'Save failed'
  return ''
}

type ViewMode = 'live' | 'source' | 'read'

const VIEW_MODES: readonly SegmentedOption<ViewMode>[] = [
  { value: 'live', label: 'Live', title: 'Edit the rendered note' },
  { value: 'source', label: 'Source', title: 'Edit the raw markdown' },
  { value: 'read', label: 'Read', title: 'Read the rendered note without editing' },
]

/** Reading always renders the note; raw markdown is only ever shown to edit it. */
function useViewMode(toggles: PanelToggles): [ViewMode, (mode: ViewMode) => void] {
  const { previewMode, setPreviewMode } = useEditorStore()
  const mode: ViewMode = toggles.readingMode ? 'read' : previewMode ? 'live' : 'source'
  const choose = (next: ViewMode) => {
    toggles.setReadingMode(next === 'read')
    setPreviewMode(next !== 'source')
  }
  return [mode, choose]
}

function NotepadToolbar(props: { toggles: PanelToggles; noteId: string }): React.JSX.Element {
  const { toggles, noteId } = props
  const { isDirty, saveStatus } = useEditorStore()
  const [mode, setMode] = useViewMode(toggles)
  const saveLabel = saveStatusLabel(isDirty, saveStatus)
  return (
    <div className="notepad-view__toolbar">
      <NoteBreadcrumb noteId={noteId} />
      <span className="notepad-view__save">
        {saveLabel === 'Saved' && <CloudCheck aria-hidden="true" />}
        <span className="notepad-view__save-status">{saveLabel}</span>
      </span>
      <span className="notepad-view__toolbar-spacer" />
      <SegmentedControl
        label="View"
        size="sm"
        options={VIEW_MODES}
        value={mode}
        onChange={setMode}
      />
      <PanelToggleButtons toggles={toggles} />
    </div>
  )
}

/** Where the open note lives: its folder, or "Notes" at the root, then its title. */
function NoteBreadcrumb({ noteId }: { noteId: string }): React.JSX.Element {
  const { notes, diagrams, folders } = useNotesStore()
  const item = notes.find((n) => n.id === noteId) ?? diagrams.find((d) => d.id === noteId)
  const folder = folders.find((f) => f.id === item?.folderId)
  return (
    <nav className="notepad-view__crumb" aria-label="Breadcrumb">
      <span>{folder?.name ?? 'Notes'}</span>
      <span className="notepad-view__crumb-separator" aria-hidden="true">
        /
      </span>
      <span className="notepad-view__crumb-title">{item?.title ?? ''}</span>
    </nav>
  )
}

function PanelToggleButtons({ toggles }: { toggles: PanelToggles }): React.JSX.Element {
  const { showOutline, showComments } = toggles
  return (
    <>
      <IconButton
        icon={ListTree}
        label="Outline"
        description={showOutline ? 'Hide the heading outline' : 'Show the heading outline'}
        pressed={showOutline}
        onClick={() => toggles.setShowOutline((v) => !v)}
      />
      <IconButton
        icon={MessageSquare}
        label="Comments"
        description={showComments ? 'Hide comments' : 'Show comments'}
        pressed={showComments}
        onClick={() => toggles.setShowComments((v) => !v)}
      />
    </>
  )
}

/** Shows "View comment" over the hovered anchor; going to a comment flashes its card. */
function useAnchorHover(
  session: NoteSession,
  editorWrapRef: React.RefObject<HTMLDivElement | null>
) {
  const { hover, setActiveCommentId } = session

  function handleEditorMouseOver(e: React.MouseEvent<HTMLDivElement>) {
    const hovered = hoveredAnchor(e)
    if (!hovered) return
    hover.cancelHoverHide()
    const wrapRect = editorWrapRef.current?.getBoundingClientRect()
    const anchorRect = hovered.anchor.getBoundingClientRect()
    if (wrapRect) hover.setCommentHover({ id: hovered.id, top: anchorRect.top - wrapRect.top })
  }

  function goToComment(id: string) {
    hover.cancelHoverHide()
    hover.setCommentHover(null)
    setActiveCommentId(id)
    setTimeout(() => setActiveCommentId(null), 1600)
  }

  return { handleEditorMouseOver, goToComment }
}

/** A local edit marks the note unsaved and schedules its save; a new view gets the highlights. */
function editorCallbacks(session: NoteSession) {
  return {
    onChange: (newBody: string) => {
      useEditorStore.getState().markDirty(newBody)
      session.scheduleAutosave(newBody)
    },
    onAnchorsReady: (getView: () => EditorView | null) => {
      const v = getView()
      session.editorViewRef.current = v
      if (v && session.selectedNoteId) applyStoredAnchors(v)
    },
  }
}

function NoteEditorPane(props: { session: NoteSession; readingMode: boolean }) {
  const { session } = props
  const editorWrapRef = useRef<HTMLDivElement>(null)
  const { handleEditorMouseOver, goToComment } = useAnchorHover(session, editorWrapRef)

  return (
    <div
      ref={editorWrapRef}
      className="notepad-view__editor-wrap"
      onMouseOver={handleEditorMouseOver}
      onMouseLeave={session.hover.scheduleHoverHide}
    >
      {/* Mounted once the selected note's body is in: an editor mounted before then
          is replaced when it arrives, and what was typed into it is lost. */}
      {session.loadedNoteId === session.selectedNoteId && (
        <LoadedNoteEditor {...props} onGoToComment={goToComment} />
      )}
    </div>
  )
}

interface LoadedNoteEditorProps {
  session: NoteSession
  readingMode: boolean
  onGoToComment: (commentId: string) => void
}

/** The editor on the loaded note's body, with its comment overlays. */
function LoadedNoteEditor({ session, readingMode, onGoToComment }: LoadedNoteEditorProps) {
  const { draft, hover } = session
  const { bodyDraft, previewMode } = useEditorStore()
  const { onChange, onAnchorsReady } = editorCallbacks(session)
  return (
    <>
      <NoteEditor
        key={session.loadedNoteId}
        initialDoc={bodyDraft}
        onChange={onChange}
        onAnchorsReady={onAnchorsReady}
        onSelectionChange={draft.onSelectionChange}
        readOnly={readingMode}
        sourceMode={!previewMode}
      />
      <EditorCommentOverlays draft={draft} hover={hover} onGoToComment={onGoToComment} />
    </>
  )
}

function NotepadRail(props: { session: NoteSession; toggles: PanelToggles }) {
  const { session, toggles } = props
  const { selectedNoteId, editorViewRef } = session
  const { showOutline, showComments } = toggles
  return (
    <div className="notepad-view__rail" hidden={!selectedNoteId || (!showOutline && !showComments)}>
      {selectedNoteId && showOutline && (
        <NoteOutline
          onSelect={(pos) => scrollToPosition(editorViewRef.current, pos)}
          onClose={() => toggles.setShowOutline(false)}
        />
      )}
      <RailComments session={session} hidden={!showComments} />
    </div>
  )
}

function RailComments(props: { session: NoteSession; hidden: boolean }) {
  const { session, hidden } = props
  const { selectedNoteId, editorViewRef, commentPanelRef } = session
  return (
    <div
      className="notepad-view__comments"
      role="complementary"
      aria-label="Comments"
      ref={commentPanelRef}
      hidden={hidden}
    >
      {selectedNoteId && (
        <CommentColumn
          noteId={selectedNoteId}
          draft={session.draft}
          viewRef={editorViewRef}
          anchorTops={session.anchorTops}
          containerHeight={session.panelContentHeight}
          activeCommentId={session.activeCommentId}
        />
      )}
    </div>
  )
}
