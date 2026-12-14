import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import React from 'react'
import { useNotesStore } from '../../src/stores/notes.store'
import type { NoteListItem } from '../../src/db/types'

const mockInvoke = vi.fn()
const mockRecord = vi.fn()
const mockSettings = vi.fn()

beforeEach(() => {
  mockSettings.mockResolvedValue({ values: {} })
  vi.stubGlobal('electronAPI', {
    extensionBridge: { invoke: mockInvoke },
    extension: { getSettingsValues: mockSettings },
    usage: { record: mockRecord },
  })
})

import { ExportDialog } from '../../src/components/ExportDialog'

const dummyNote: NoteListItem = {
  id: 'n1',
  title: 'Note 1',
  updatedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  archivedAt: null,
  tags: [],
  bodyPreview: '',
  sortOrder: 0,
  folderId: null,
}

/** Whether the comment format or scope option of this name is the chosen one. */
function isChosen(name: string): boolean {
  return screen.getByRole('radio', { name }).getAttribute('aria-checked') === 'true'
}

describe('ExportDialog', exportDialogTests)
describe('ExportDialog settings', exportDialogSettingsTests)

function exportDialogTests() {
  beforeEach(() => {
    useNotesStore.setState({
      notes: [],
      selectedNoteId: null,
      archivedVisible: false,
      showQuickCreate: false,
    })
  })

  describe('picking a folder', exportDialogPickingFolderTests)
  describe('scope', exportDialogScopeTests)
  describe('options', exportDialogOptionsTests)
  describe('comment format', exportDialogCommentFormatTests)
  describe('export button', exportDialogExportButtonTests)
  describe('running', exportDialogRunningTests)
  describe('preview', exportDialogPreviewTests)
}

function exportDialogPreviewTests() {
  it('previews the front matter with one field per line', () => {
    useNotesStore.setState({ notes: [{ ...dummyNote, tags: ['platform', 'design'] }] })
    render(<ExportDialog onClose={vi.fn()} />)
    expect(screen.getByText('title: Note 1')).toBeTruthy()
    expect(screen.getByText('tags: [platform, design]')).toBeTruthy()
  })
}

function exportDialogPickingFolderTests() {
  it('Choose… asks export.pickFolder for a folder and shows the picked path', async () => {
    mockInvoke.mockResolvedValueOnce({ data: '/Users/test/notes' })
    const user = userEvent.setup()
    render(<ExportDialog onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /choose folder|choose…/i }))
    expect(await screen.findByDisplayValue('/Users/test/notes')).toBeTruthy()
    expect(mockInvoke).toHaveBeenCalledWith('terminator.notepad:export.pickFolder', {})
  })
}

function exportDialogScopeTests() {
  it.each([
    { notes: [], label: 'All notes (0)' },
    { notes: [dummyNote], label: 'All notes (1)' },
  ])('labels the all-notes scope tab $label from the store', ({ notes, label }) => {
    useNotesStore.setState({ notes })
    render(<ExportDialog onClose={vi.fn()} />)
    expect(screen.getByRole('radio', { name: label })).toBeTruthy()
  })

  it('shows "Selected (1)" tab when noteId prop is provided', () => {
    render(<ExportDialog onClose={vi.fn()} noteId="n1" />)
    expect(screen.getByRole('radio', { name: 'Selected (1)' })).toBeDefined()
  })

  it('does not show "Selected (1)" tab without noteId prop', () => {
    render(<ExportDialog onClose={vi.fn()} />)
    expect(screen.queryByText('Selected (1)')).toBeNull()
  })
}

function exportDialogOptionsTests() {
  it.each([
    { label: 'Include YAML front matter', payload: { includeFrontmatter: false } },
    { label: 'Overwrite earlier exports', payload: { overwriteById: false } },
    { label: 'Include diagrams', payload: { includeDiagrams: false } },
  ])('turning off $label sends $payload to export.run', async ({ label, payload }) => {
    const user = userEvent.setup()
    mockInvoke.mockResolvedValueOnce({ data: { exported: 0 } })
    render(<ExportDialog onClose={vi.fn()} />)
    await user.click(screen.getByRole('checkbox', { name: label }))
    await user.click(screen.getByRole('button', { name: 'Export 0 notes' }))
    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith(
        'terminator.notepad:export.run',
        expect.objectContaining(payload)
      )
    )
  })
}

function exportDialogCommentFormatTests() {
  it('sends the comment format picked in the Export comments control to export.run', async () => {
    const user = userEvent.setup()
    mockInvoke.mockResolvedValueOnce({ data: { exported: 0 } })
    render(<ExportDialog onClose={vi.fn()} />)
    await user.click(screen.getByRole('radio', { name: 'Both' }))
    await user.click(screen.getByRole('button', { name: 'Export 0 notes' }))
    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith(
        'terminator.notepad:export.run',
        expect.objectContaining({ commentFormat: 'both' })
      )
    )
  })
}

function exportDialogExportButtonTests() {
  it('Export button shows note count from store', () => {
    useNotesStore.setState({
      notes: [dummyNote, dummyNote],
      selectedNoteId: null,
      archivedVisible: false,
      showQuickCreate: false,
    })
    render(<ExportDialog onClose={vi.fn()} />)
    expect(screen.getByText('Export 2 notes')).toBeDefined()
  })

  it('cancel button calls onClose', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<ExportDialog onClose={onClose} />)
    await user.click(screen.getByRole('button', { name: /^cancel$/i }))
    expect(onClose).toHaveBeenCalled()
  })
}

function exportDialogRunningTests() {
  it('counts a finished export as one use of the export feature', async () => {
    mockInvoke.mockResolvedValueOnce({ data: { exported: 1 } })
    const user = userEvent.setup()
    render(<ExportDialog onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Export 0 notes' }))
    await waitFor(() => expect(mockRecord).toHaveBeenCalledWith('export'))
  })

  it('Export button calls export.run IPC', async () => {
    mockInvoke.mockResolvedValueOnce({ data: { exported: 1 } })
    const user = userEvent.setup()
    render(<ExportDialog onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Export 0 notes' }))
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith(
        'terminator.notepad:export.run',
        expect.objectContaining({ folder: '~/Documents/Terminator Notes', scope: 'all' })
      )
    })
  })
}

function exportDialogSettingsTests() {
  beforeEach(() => {
    mockInvoke.mockResolvedValue({ data: { exported: 1, diagrams: 0 } })
    useNotesStore.setState({ notes: [dummyNote], diagrams: [] })
  })
  describe('chosen in Settings', exportDialogSettingsChosenTests)
  describe('unusable in Settings', exportDialogSettingsUnusableTests)
}

function exportDialogSettingsChosenTests() {
  it('starts on the comment format and folder chosen in Settings', async () => {
    mockSettings.mockResolvedValueOnce({
      values: {
        'terminator.notepad.commentExportFormat': 'inline',
        'terminator.notepad.exportPath': '/tmp/my-notes',
      },
    })
    render(<ExportDialog onClose={vi.fn()} />)

    await screen.findByDisplayValue('/tmp/my-notes')
    expect(isChosen('Inline HTML')).toBe(true)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Export 1 note' }))
    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith(
        'terminator.notepad:export.run',
        expect.objectContaining({ folder: '/tmp/my-notes', commentFormat: 'inline' })
      )
    )
  })
}

function exportDialogSettingsUnusableTests() {
  it('keeps the Sidecar JSON default when Settings holds an unknown comment format', async () => {
    mockSettings.mockResolvedValueOnce({
      values: {
        'terminator.notepad.commentExportFormat': 'carrier pigeon',
        'terminator.notepad.exportPath': '/tmp/my-notes',
      },
    })
    render(<ExportDialog onClose={vi.fn()} />)

    // The folder shows once the settings are applied, so the format below was read too.
    await screen.findByDisplayValue('/tmp/my-notes')
    expect(isChosen('Sidecar JSON')).toBe(true)
  })

  it('keeps the default folder when Settings holds a blank export path', async () => {
    mockSettings.mockResolvedValueOnce({
      values: {
        'terminator.notepad.commentExportFormat': 'inline',
        'terminator.notepad.exportPath': '   ',
      },
    })
    render(<ExportDialog onClose={vi.fn()} />)

    await waitFor(() => expect(isChosen('Inline HTML')).toBe(true))
    expect(screen.getByLabelText<HTMLInputElement>('Destination folder').value).toBe(
      '~/Documents/Terminator Notes'
    )
  })
}
