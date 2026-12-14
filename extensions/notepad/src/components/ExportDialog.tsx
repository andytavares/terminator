import React, { useState, useCallback, useEffect } from 'react'
import { Folder } from 'lucide-react'
import {
  Button,
  Checkbox,
  Dialog,
  SegmentedControl,
  type SegmentedOption,
} from '@terminator/extension-ui'
import { useNotesStore } from '../stores/notes.store'
import type { NoteListItem } from '../db/types'
import { recordUsage } from '@terminator/extension-sdk/renderer'

type ExportScope = 'all' | 'note'
type CommentFormat = 'sidecar' | 'inline' | 'both'

/** What the dialog exports, and how. */
interface ExportOptions {
  folder: string
  scope: ExportScope
  includeFrontmatter: boolean
  commentFormat: CommentFormat
  overwriteById: boolean
  includeDiagrams: boolean
}

interface ExportResult {
  notes: number
  diagrams: number
  time: string
}

type OptionsUpdate = (patch: Partial<ExportOptions>) => void

interface ExportDialogProps {
  onClose: () => void
  noteId?: string
}

interface OptionFieldProps {
  options: ExportOptions
  update: OptionsUpdate
}

interface CheckRowProps {
  label: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
}

const DEFAULT_OPTIONS: ExportOptions = {
  folder: '~/Documents/Terminator Notes',
  scope: 'all',
  includeFrontmatter: true,
  commentFormat: 'sidecar',
  overwriteById: true,
  includeDiagrams: true,
}

const COMMENT_FORMAT_LABELS: Record<CommentFormat, string> = {
  sidecar: 'Sidecar JSON',
  inline: 'Inline HTML',
  both: 'Both',
}

function previewSlug(title: string, id: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) +
    '-' +
    id.slice(0, 8) +
    '.md'
  )
}

const COMMENT_FORMATS: readonly CommentFormat[] = ['sidecar', 'inline', 'both']

/** The export folder and comment format Notepad's settings choose, where they choose one. */
function settingsDefaults(values: Record<string, unknown>): Partial<ExportOptions> {
  const folder = values['terminator.notepad.exportPath']
  const format = values['terminator.notepad.commentExportFormat'] as CommentFormat
  return {
    ...(typeof folder === 'string' && folder.trim() ? { folder } : {}),
    ...(COMMENT_FORMATS.includes(format) ? { commentFormat: format } : {}),
  }
}

/** Starts the options on the export folder and comment format set in Notepad's settings, once read. */
function useExportSettings(setOptions: React.Dispatch<React.SetStateAction<ExportOptions>>): void {
  useEffect(() => {
    void window.electronAPI.extension
      .getSettingsValues()
      .then(({ values }) =>
        setOptions((previous) => ({ ...previous, ...settingsDefaults(values) }))
      )
      .catch(() => {})
  }, [setOptions])
}

function noteCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'note' : 'notes'}`
}

/** How many notes and diagrams the chosen scope exports. */
function useExportCounts(options: ExportOptions) {
  const { notes, diagrams } = useNotesStore()
  const scopeCount = options.scope === 'all' ? notes.filter((n) => !n.archivedAt).length : 1
  const exportsDiagrams = options.scope === 'all' && options.includeDiagrams
  const diagramCount = exportsDiagrams ? diagrams.filter((d) => !d.archivedAt).length : 0
  return { scopeCount, diagramCount }
}

/** The note the preview shows: the selected one, or the first in the list. */
function usePreviewNote(noteId: string | undefined): NoteListItem | undefined {
  const { notes } = useNotesStore()
  return noteId ? notes.find((n) => n.id === noteId) : notes[0]
}

export function ExportDialog({ onClose, noteId }: ExportDialogProps): React.JSX.Element {
  const [options, setOptions] = useState<ExportOptions>(DEFAULT_OPTIONS)
  const updateOptions: OptionsUpdate = (patch) =>
    setOptions((previous) => ({ ...previous, ...patch }))
  useExportSettings(setOptions)
  const { running, exportResult, handleExport } = useExportRun(options, noteId)

  const { scopeCount, diagramCount } = useExportCounts(options)
  const exportLabel = running ? 'Exporting…' : `Export ${noteCountLabel(scopeCount)}`
  const exportSummary = exportResult
    ? lastExportText(exportResult)
    : pendingExportText(scopeCount, diagramCount)

  return (
    <Dialog
      title="Export to Markdown"
      size="wide"
      onDismiss={onClose}
      actions={[
        { label: 'Cancel', onSelect: onClose },
        { label: exportLabel, tone: 'primary', onSelect: () => void handleExport() },
      ]}
    >
      <div className="notepad-export-dialog__body">
        <div className="notepad-export-dialog__options">
          <ExportOptionFields options={options} update={updateOptions} noteId={noteId} />
        </div>
        <PreviewColumn note={usePreviewNote(noteId)} options={options} summary={exportSummary} />
      </div>
    </Dialog>
  )
}

interface PreviewColumnProps {
  note: NoteListItem | undefined
  options: ExportOptions
  summary: string
}

function PreviewColumn({ note, options, summary }: PreviewColumnProps): React.JSX.Element {
  return (
    <div className="notepad-export-dialog__preview-column">
      <div className="notepad-export-dialog__field-label">Preview of the first file</div>
      {note && <ExportPreview note={note} options={options} />}
      <p className="notepad-export-dialog__footer-meta">{summary}</p>
    </div>
  )
}

function lastExportText(result: ExportResult): string {
  const diagramsText = result.diagrams > 0 ? `, ${result.diagrams} diagrams` : ''
  return `Last export: ${result.time} → ${result.notes} notes${diagramsText}`
}

function pendingExportText(scopeCount: number, diagramCount: number): string {
  const diagramsText = diagramCount > 0 ? ` + ${diagramCount} diagrams` : ''
  return `${noteCountLabel(scopeCount)}${diagramsText} will be exported`
}

/** Running the export with the chosen options, and what it reported last. */
function useExportRun(options: ExportOptions, noteId: string | undefined) {
  const [running, setRunning] = useState(false)
  const [exportResult, setExportResult] = useState<ExportResult | null>(null)

  const handleExport = useCallback(async () => {
    if (!options.folder || running) return
    if (options.scope === 'note' && !noteId) return
    setRunning(true)
    try {
      setExportResult(await runExport(options, noteId))
      recordUsage('export')
    } finally {
      setRunning(false)
    }
  }, [options, noteId, running])

  return { running, exportResult, handleExport }
}

async function runExport(
  options: ExportOptions,
  noteId: string | undefined
): Promise<ExportResult> {
  const { scope } = options
  const result = await window.electronAPI.extensionBridge.invoke('terminator.notepad:export.run', {
    folder: options.folder,
    scope,
    ...(scope === 'note' && noteId ? { noteId } : {}),
    includeFrontmatter: options.includeFrontmatter,
    commentFormat: options.commentFormat,
    overwriteById: options.overwriteById,
    includeDiagrams: scope === 'all' ? options.includeDiagrams : false,
  })
  const data = (result as { data?: { exported: number; diagrams: number } }).data
  return { notes: data?.exported ?? 0, diagrams: data?.diagrams ?? 0, time: exportTime(new Date()) }
}

function exportTime(now: Date): string {
  const day = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `${day}, ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`
}

function ExportOptionFields(props: OptionFieldProps & { noteId?: string }): React.JSX.Element {
  const { options, update } = props
  return (
    <>
      <FolderField options={options} update={update} />
      <ScopeField options={options} update={update} noteId={props.noteId} />
      <ExportToggles options={options} update={update} />
    </>
  )
}

function ExportToggles({ options, update }: OptionFieldProps): React.JSX.Element {
  return (
    <>
      <CommentFormatField options={options} update={update} />
      {options.scope === 'all' && (
        <CheckRow
          label="Include diagrams"
          description="Saved as .excalidraw files in diagrams/"
          checked={options.includeDiagrams}
          onChange={(includeDiagrams) => update({ includeDiagrams })}
        />
      )}
      <CheckRow
        label="Include YAML front matter"
        description="id, title, tags and dates"
        checked={options.includeFrontmatter}
        onChange={(includeFrontmatter) => update({ includeFrontmatter })}
      />
      <CheckRow
        label="Overwrite earlier exports"
        description="Matched by note ID, so a re-export updates in place"
        checked={options.overwriteById}
        onChange={(overwriteById) => update({ overwriteById })}
      />
    </>
  )
}

function FolderField({ options, update }: OptionFieldProps): React.JSX.Element {
  const pickFolder = async () => {
    const result = await window.electronAPI.extensionBridge.invoke(
      'terminator.notepad:export.pickFolder',
      {}
    )
    const data = (result as { data: string | null }).data
    if (data) update({ folder: data })
  }
  return (
    <div className="notepad-export-dialog__field">
      <div className="notepad-export-dialog__field-label">Destination</div>
      <div className="notepad-export-dialog__folder-row">
        <Folder className="notepad-export-dialog__folder-icon" aria-hidden="true" />
        <input
          className="tmui-input notepad-export-dialog__folder-input"
          value={options.folder}
          onChange={(e) => update({ folder: e.target.value })}
          spellCheck={false}
          aria-label="Destination folder"
        />
        <Button onClick={() => void pickFolder()} aria-label="Choose folder">
          Choose…
        </Button>
      </div>
    </div>
  )
}

function ScopeField(props: OptionFieldProps & { noteId?: string }): React.JSX.Element {
  const { options, update, noteId } = props
  const { notes } = useNotesStore()
  const scopes: SegmentedOption<ExportScope>[] = [
    { value: 'all', label: `All notes (${notes.filter((n) => !n.archivedAt).length})` },
    ...(noteId ? [{ value: 'note' as const, label: 'Selected (1)' }] : []),
  ]
  return (
    <div className="notepad-export-dialog__field">
      <div className="notepad-export-dialog__field-label">Notes</div>
      <SegmentedControl
        label="Notes"
        options={scopes}
        value={options.scope}
        onChange={(scope) => update({ scope })}
      />
    </div>
  )
}

function CheckRow({ label, description, checked, onChange }: CheckRowProps): React.JSX.Element {
  return (
    <div className="notepad-export-dialog__check-row">
      <Checkbox label={label} checked={checked} onChange={onChange} />
      <span className="notepad-export-dialog__check-text">
        {label}
        <span className="notepad-export-dialog__check-description">{description}</span>
      </span>
    </div>
  )
}

const COMMENT_FORMAT_OPTIONS: readonly SegmentedOption<CommentFormat>[] = COMMENT_FORMATS.map(
  (format) => ({ value: format, label: COMMENT_FORMAT_LABELS[format] })
)

function CommentFormatField({ options, update }: OptionFieldProps): React.JSX.Element {
  return (
    <div className="notepad-export-dialog__field">
      <div className="notepad-export-dialog__field-label">Comments</div>
      <SegmentedControl
        label="Export comments"
        options={COMMENT_FORMAT_OPTIONS}
        value={options.commentFormat}
        onChange={(commentFormat) => update({ commentFormat })}
      />
    </div>
  )
}

function ExportPreview(props: { note: NoteListItem; options: ExportOptions }): React.JSX.Element {
  const { note, options } = props
  const frontMatter = options.includeFrontmatter
    ? [`id: ${note.id.slice(0, 8)}…`, `title: ${note.title}`, `tags: [${note.tags.join(', ')}]`]
    : []
  return (
    <div className="notepad-export-dialog__preview">
      <div className="notepad-export-dialog__preview-filename">
        {previewSlug(note.title, note.id)}
      </div>
      {frontMatter.length > 0 && (
        <>
          <div>---</div>
          {frontMatter.map((line) => (
            <div key={line}>{line}</div>
          ))}
          <div>---</div>
        </>
      )}
      <div className="notepad-export-dialog__preview-heading">{`# ${note.title}`}</div>
    </div>
  )
}
