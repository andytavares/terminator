import React, { useEffect, useRef, useState } from 'react'
import { X, Eye, Pencil, Folder, Calendar, Link, Circle, CircleCheck } from 'lucide-react'
import { Button, IconButton, Markdown } from '@terminator/extension-ui'
import { openInBrowser } from '@terminator/extension-sdk/renderer'
import type { IndexedTask } from '../vault/types'
import { formatDayHeading, formatRecurrenceRule } from './daily-log-format'

interface TaskDetail {
  description: string
  acceptanceCriteria: string
  devHints: string
}

interface Section {
  key: keyof TaskDetail
  label: string
  placeholder: string
}

interface SectionEditorProps {
  label: string
  value: string
  placeholder: string
  onSave: (val: string) => Promise<void>
}

type Draft = ReturnType<typeof useSectionDraft>

interface EditorProps {
  d: Draft
  placeholder: string
}

interface PreviewProps {
  value: string
  placeholder: string
  onEdit: () => void
}

interface TaskDetailPanelProps {
  taskId: string
  taskText: string
  /** The task as the list has it, for its facts and subtasks. */
  task?: IndexedTask
  onClose: () => void
}

type TaskDetailOutcome = { detail: TaskDetail } | { error: string } | Record<string, never>

const SECTIONS: Section[] = [
  {
    key: 'description',
    label: 'Description',
    placeholder: 'What does this task involve? Markdown works.',
  },
  {
    key: 'acceptanceCriteria',
    label: 'Acceptance criteria',
    placeholder: '- [ ] One result a reviewer can check',
  },
  {
    key: 'devHints',
    label: 'Dev hints',
    placeholder: 'Notes, links and gotchas for whoever picks this up.',
  },
]

/** A section's draft, whether it is being edited, and its save, reset when the value changes. */
function useSectionDraft(value: string, onSave: (val: string) => Promise<void>) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [saving, setSaving] = useState(false)
  const [draftSource, setDraftSource] = useState(value)
  if (draftSource !== value) {
    setDraftSource(value)
    // An agent can change the text while a person types: what they typed stays.
    if (!editing) setDraft(value)
  }

  async function save() {
    setSaving(true)
    try {
      await onSave(draft)
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  function cancel() {
    setDraft(value)
    setEditing(false)
  }

  return { editing, setEditing, draft, setDraft, saving, save, cancel }
}

/** Moves focus into the textarea, caret at the end, when editing starts. */
function useFocusAtEnd(textareaRef: React.RefObject<HTMLTextAreaElement | null>, d: Draft) {
  useEffect(() => {
    if (d.editing && textareaRef.current) {
      textareaRef.current.focus()
      textareaRef.current.setSelectionRange(d.draft.length, d.draft.length)
    }
  }, [d.editing]) // eslint-disable-line react-hooks/exhaustive-deps
}

function SectionTextEditor({ d, placeholder }: EditorProps): React.JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  useFocusAtEnd(textareaRef, d)
  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') d.cancel()
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void d.save()
  }
  return (
    <div className="tv-detail__editor">
      <textarea
        ref={textareaRef}
        className="tv-detail__textarea"
        value={d.draft}
        onChange={(e) => d.setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        rows={6}
      />
      <div className="tv-detail__editor-actions">
        <Button variant="primary" size="sm" onClick={() => void d.save()} disabled={d.saving}>
          {d.saving ? '…' : 'Save'}
        </Button>
        <Button variant="ghost" size="sm" onClick={d.cancel}>
          Cancel
        </Button>
        <span className="tv-detail__editor-hint">⌘↵ to save · Esc to cancel</span>
      </div>
    </div>
  )
}

/** The rendered section; clicking it edits, except on a link, which opens itself. */
function SectionPreview({ value, placeholder, onEdit }: PreviewProps): React.JSX.Element {
  const empty = !value.trim()
  return (
    <div
      className={`tv-detail__preview${empty ? ' tv-detail__preview--empty' : ''}`}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a')) return
        onEdit()
      }}
      title="Click to edit"
    >
      {empty ? (
        <span className="tv-detail__empty-hint">{placeholder.split('\n')[0]}</span>
      ) : (
        <Markdown fetchesNothing className="tv-detail__markdown" onOpenLink={openInBrowser}>
          {value}
        </Markdown>
      )}
    </div>
  )
}

function SectionEditor(props: SectionEditorProps) {
  const { label, value, placeholder, onSave } = props
  const d = useSectionDraft(value, onSave)
  const toggleSectionEdit = () => (d.editing ? void d.save() : d.setEditing(true))
  return (
    <div className="tv-detail__section">
      <div className="tv-detail__section-header">
        <h3 className="tv-detail__section-label">{label}</h3>
        <IconButton
          icon={d.editing ? Eye : Pencil}
          label={d.editing ? 'Preview' : 'Edit'}
          size="sm"
          onClick={toggleSectionEdit}
          disabled={d.saving}
        />
      </div>
      {d.editing ? (
        <SectionTextEditor d={d} placeholder={placeholder} />
      ) : (
        <SectionPreview value={value} placeholder={placeholder} onEdit={() => d.setEditing(true)} />
      )}
    </div>
  )
}

function toDetail(r: Partial<TaskDetail>): TaskDetail {
  return {
    description: r.description ?? '',
    acceptanceCriteria: r.acceptanceCriteria ?? '',
    devHints: r.devHints ?? '',
  }
}

async function fetchTaskDetail(taskId: string): Promise<TaskDetailOutcome> {
  try {
    const result = await window.electronAPI.extensionBridge.invoke(
      'task-vault:vault:get-task-detail',
      { taskId }
    )
    if (!result || typeof result !== 'object') return {}
    if ('error' in result) return { error: (result as { error: string }).error }
    return { detail: toDetail(result as Partial<TaskDetail>) }
  } catch (err) {
    return { error: String(err) }
  }
}

const EMPTY_DETAIL: TaskDetail = { description: '', acceptanceCriteria: '', devHints: '' }

/** The task's detail, loaded per task id and after each change to the vault, and a field's save. */
function useTaskDetail(taskId: string) {
  const [detail, setDetail] = useState<TaskDetail>(EMPTY_DETAIL)
  const [loaded, setLoaded] = useState<{ taskId: string; error: string | null } | null>(null)
  const loading = loaded?.taskId !== taskId
  const error = loaded && !loading ? loaded.error : null

  useEffect(() => {
    let current = true
    async function load() {
      const outcome = await fetchTaskDetail(taskId)
      if (!current) return
      if ('detail' in outcome) setDetail(outcome.detail)
      setLoaded({ taskId, error: 'error' in outcome ? outcome.error : null })
    }
    void load()
    const { on } = window.electronAPI.extensionBridge
    const stop = on('task-vault:push:index-updated', () => void load())
    return () => {
      current = false
      stop()
    }
  }, [taskId])

  async function saveField(field: keyof TaskDetail, value: string) {
    setDetail((shown) => ({ ...shown, [field]: value }))
    await window.electronAPI.extensionBridge.invoke('task-vault:vault:save-task-detail', {
      taskId,
      [field]: value,
    })
  }

  return { detail, loading, error, saveField: saveField }
}

interface Fact {
  term: string
  icon?: React.ElementType
  value: string
  muted: boolean
}

/** A fact: its value, or the gap word in muted text when the task has none. */
function fact(term: string, [value, gap]: [string | undefined, string], icon?: React.ElementType) {
  return { term, icon, value: value || gap, muted: !value }
}

function factsOf(task: IndexedTask): Fact[] {
  const linked = task.terminatorLinks.length > 0 ? 'Linked' : undefined
  const repeat = task.recurrenceRule && formatRecurrenceRule(task.recurrenceRule)
  return [
    fact('Project', [task.project, 'None'], Folder),
    fact('Context', [task.context && `+${task.context}`, 'None']),
    fact('Due', [task.dueDate && formatDayHeading(task.dueDate), 'None'], Calendar),
    fact('Repeat', [repeat, 'Never']),
    fact('Terminal', [linked, 'Link a terminal'], Link),
  ]
}

function Facts({ task }: { task: IndexedTask }): React.JSX.Element {
  return (
    <dl className="tv-detail__facts" role="group" aria-label="Facts">
      {factsOf(task).map(({ term, icon: Icon, value, muted }) => (
        <React.Fragment key={term}>
          <dt>{term}</dt>
          <dd className={muted ? 'tv-detail__fact--muted' : undefined}>
            {Icon && <Icon className="tm-icon-sm" aria-hidden="true" />}
            {value}
          </dd>
        </React.Fragment>
      ))}
    </dl>
  )
}

function Subtasks({ subtasks }: { subtasks: IndexedTask[] }): React.JSX.Element | null {
  if (subtasks.length === 0) return null
  const done = subtasks.filter((s) => s.status === 'done').length
  return (
    <section className="tv-detail__section" aria-label="Subtasks">
      <h3 className="tv-detail__section-label">
        Subtasks <em className="tv-detail__count">{`${done}/${subtasks.length}`}</em>
      </h3>
      <ul className="tv-detail__subtasks">
        {subtasks.map((s) => (
          <li key={s.id}>
            {s.status === 'done' ? (
              <CircleCheck className="tm-icon-sm" aria-hidden="true" />
            ) : (
              <Circle className="tm-icon-sm" aria-hidden="true" />
            )}
            {s.text}
          </li>
        ))}
      </ul>
    </section>
  )
}

function DetailSections({ taskId }: { taskId: string }): React.JSX.Element {
  const { detail, loading, error, saveField } = useTaskDetail(taskId)
  if (loading) return <div className="tv-detail-panel__loading">Loading…</div>
  if (error) return <div className="tv-detail-panel__error">{error}</div>
  return (
    <>
      {SECTIONS.map((s) => (
        <SectionEditor
          key={s.key}
          label={s.label}
          value={detail[s.key]}
          placeholder={s.placeholder}
          onSave={(val) => saveField(s.key, val)}
        />
      ))}
    </>
  )
}

export function TaskDetailPanel(props: TaskDetailPanelProps) {
  const { taskId, taskText, task, onClose } = props
  return (
    <div className="tv-detail-panel">
      <div className="tv-detail-panel__header">
        <h2 className="tv-detail-panel__title" title={taskText}>
          {taskText}
        </h2>
        <IconButton icon={X} label="Close detail panel" size="sm" onClick={onClose} />
      </div>
      <div className="tv-detail-panel__body">
        {task && <Facts task={task} />}
        {task && <Subtasks subtasks={task.subtasks ?? []} />}
        <DetailSections taskId={taskId} />
      </div>
    </div>
  )
}
