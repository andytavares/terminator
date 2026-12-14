import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'

const CREATED = { data: { id: 'n1', title: 'Test', createdAt: '2026-01-01T00:00:00Z' } }
const mockInvoke = vi.fn()
const mockRecord = vi.fn()

beforeEach(() => {
  mockInvoke.mockResolvedValue(CREATED)
  vi.stubGlobal('electronAPI', {
    extensionBridge: { invoke: mockInvoke },
    extension: { getSettingsValues: vi.fn().mockResolvedValue({ values: {} }) },
    usage: { record: mockRecord },
  })
})

import { QuickCreateOverlay } from '../../src/components/QuickCreateOverlay'
import { useNotesStore } from '../../src/stores/notes.store'

afterEach(() => {
  cleanup()
  useNotesStore.setState({ showQuickCreate: false, folders: [] })
})

describe('QuickCreateOverlay', () => {
  it('renders title input and editor container', () => {
    useNotesStore.setState({ showQuickCreate: true })
    render(<QuickCreateOverlay />)
    expect(screen.getByPlaceholderText(/title/i)).toBeTruthy()
    // Body is now a CodeMirror editor (NoteEditor), not a textarea
    expect(screen.getByTestId('editor')).toBeTruthy()
  })

  it('Esc key closes the overlay via store', async () => {
    const user = userEvent.setup()
    useNotesStore.setState({ showQuickCreate: true })
    render(<QuickCreateOverlay />)
    expect(screen.getByPlaceholderText('Title').matches(':focus')).toBe(true)
    await user.keyboard('{Escape}')
    expect(useNotesStore.getState().showQuickCreate).toBe(false)
  })

  it('Cancel button closes the overlay via store', async () => {
    const user = userEvent.setup()
    useNotesStore.setState({ showQuickCreate: true })
    render(<QuickCreateOverlay />)
    await user.click(screen.getByRole('button', { name: /cancel/i }))
    expect(useNotesStore.getState().showQuickCreate).toBe(false)
  })
})

describe('QuickCreateOverlay focus', () => {
  afterEach(() => vi.useRealTimers())

  it('puts focus in the title as it opens', () => {
    useNotesStore.setState({ showQuickCreate: true })
    render(<QuickCreateOverlay />)
    expect(screen.getByPlaceholderText('Title').matches(':focus')).toBe(true)
  })

  // A late focus() would take the keyboard back from whatever the user went to since,
  // such as the app's Quick actions opened over the overlay.
  it('never takes focus back after something else has it', () => {
    vi.useFakeTimers()
    useNotesStore.setState({ showQuickCreate: true })
    render(<QuickCreateOverlay />)
    const elsewhere = document.createElement('button')
    document.body.appendChild(elsewhere)
    elsewhere.focus()
    vi.advanceTimersByTime(1000)
    expect(elsewhere.matches(':focus')).toBe(true)
    elsewhere.remove()
  })
})

describe('QuickCreateOverlay export name', () => {
  it('names the Markdown file a note exports as, from its title', async () => {
    const user = userEvent.setup()
    useNotesStore.setState({ showQuickCreate: true })
    render(<QuickCreateOverlay />)
    await user.type(screen.getByPlaceholderText('Title'), 'Rate limit design')
    expect(screen.getByText('Exports as rate-limit-design.md')).toBeTruthy()
  })
})

describe('QuickCreateOverlay kind', () => {
  it('offers what to create as one choice, Note first', () => {
    useNotesStore.setState({ showQuickCreate: true })
    render(<QuickCreateOverlay />)
    expect(screen.getByRole('radiogroup', { name: 'Create' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Note' }).getAttribute('aria-checked')).toBe('true')
  })

  it('moves to the next kind with the arrow keys, and drops the note body for it', async () => {
    const user = userEvent.setup()
    useNotesStore.setState({ showQuickCreate: true })
    render(<QuickCreateOverlay />)
    const note = screen.getByRole('radio', { name: 'Note' })
    await user.click(note)
    expect(note.matches(':focus')).toBe(true)
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('radio', { name: 'Diagram' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByTestId('editor')).toBeNull()
  })
})

async function openWithKind(user: UserEvent, kind: 'Note' | 'Diagram' | 'Folder') {
  useNotesStore.setState({ showQuickCreate: true })
  render(<QuickCreateOverlay />)
  await user.click(screen.getByRole('radio', { name: kind }))
}

function invokedWith(channel: string) {
  return mockInvoke.mock.calls.filter(([ch]) => ch === channel).map(([, payload]) => payload)
}

describe('QuickCreateOverlay saving a note', () => {
  it('creates the note with the typed title and a tag still in the input, then closes', async () => {
    const user = userEvent.setup()
    await openWithKind(user, 'Note')
    await user.type(screen.getByPlaceholderText(/title/i), 'Plan')
    await user.type(screen.getByPlaceholderText('Add tag'), 'Big Idea')
    await user.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(useNotesStore.getState().showQuickCreate).toBe(false))
    expect(invokedWith('terminator.notepad:notes.create')).toEqual([
      { title: 'Plan', body: '', tags: ['big-idea'], folderId: null },
    ])
    expect(invokedWith('terminator.notepad:notes.list')).toEqual([{ includeArchived: true }])
    expect(mockRecord).toHaveBeenCalledWith('note-create')
  })

  it('stays open and can save again when creating fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockInvoke.mockRejectedValueOnce(new Error('disk full'))
    const user = userEvent.setup()
    await openWithKind(user, 'Note')
    await user.type(screen.getByPlaceholderText(/title/i), 'Plan{Enter}')
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(useNotesStore.getState().showQuickCreate).toBe(true)
    const save = screen.getByRole('button', { name: /save/i }) as HTMLButtonElement
    expect(save.disabled).toBe(false)
    error.mockRestore()
  })
})

describe('QuickCreateOverlay default tags', () => {
  it('starts with the default tags from Settings, before anything is typed', async () => {
    window.electronAPI.extension.getSettingsValues = vi
      .fn()
      .mockResolvedValue({ values: { 'terminator.notepad.defaultTags': 'e2e-tag, Deep Work' } })
    useNotesStore.setState({ showQuickCreate: true })
    render(<QuickCreateOverlay />)
    expect(await screen.findByRole('button', { name: 'Remove tag e2e-tag' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove tag deep work' })).toBeTruthy()
  })
})

describe('QuickCreateOverlay usage', () => {
  it('does not count Enter in an empty tag input', async () => {
    const user = userEvent.setup()
    await openWithKind(user, 'Note')
    await user.type(screen.getByPlaceholderText('Add tag'), '{Enter}')
    expect(mockRecord).not.toHaveBeenCalled()
  })

  it('counts a tag added with Enter', async () => {
    const user = userEvent.setup()
    await openWithKind(user, 'Note')
    await user.type(screen.getByPlaceholderText('Add tag'), 'idea{Enter}')
    expect(mockRecord).toHaveBeenCalledWith('tag')
  })
})

describe('QuickCreateOverlay saving a diagram', () => {
  it('creates an untitled diagram, refreshes the list and selects it', async () => {
    const user = userEvent.setup()
    mockInvoke.mockImplementation(async (channel: string) =>
      channel === 'terminator.notepad:diagrams.list' ? { data: [] } : { data: { id: 'd1' } }
    )
    await openWithKind(user, 'Diagram')
    await user.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(useNotesStore.getState().showQuickCreate).toBe(false))
    expect(invokedWith('terminator.notepad:diagrams.create')).toEqual([
      { title: 'Untitled diagram', tags: [], folderId: null },
    ])
    expect(useNotesStore.getState().selectedDiagramId).toBe('d1')
    expect(mockRecord).toHaveBeenCalledWith('diagram-create')
  })
})

describe('QuickCreateOverlay saving a folder', () => {
  it('creates a named folder with its name trimmed, then closes', async () => {
    const user = userEvent.setup()
    mockInvoke.mockResolvedValue({ data: [] })
    await openWithKind(user, 'Folder')
    await user.type(screen.getByPlaceholderText(/title/i), '  Work  ')
    await user.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(useNotesStore.getState().showQuickCreate).toBe(false))
    expect(invokedWith('terminator.notepad:folders.create')).toEqual([{ name: 'Work' }])
    expect(invokedWith('terminator.notepad:folders.list')).toEqual([{}])
  })

  it('creates nothing and stays open for a folder without a name', async () => {
    const user = userEvent.setup()
    await openWithKind(user, 'Folder')
    await user.click(screen.getByRole('button', { name: /save/i }))
    expect(invokedWith('terminator.notepad:folders.create')).toEqual([])
    expect(useNotesStore.getState().showQuickCreate).toBe(true)
  })
})

const FOLDERS = [
  { id: 'f-design', name: 'Design', sortOrder: 0, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'f-meetings', name: 'Meetings', sortOrder: 1, createdAt: '2026-01-01T00:00:00Z' },
]

describe('QuickCreateOverlay folder', () => {
  describe('picking', quickCreateFolderPickingTests)
  describe('unpicking', quickCreateFolderUnpickingTests)
  describe('folder kind', quickCreateFolderKindTests)
})

function quickCreateFolderPickingTests() {
  it('starts outside any folder, shown as Notes', async () => {
    const user = userEvent.setup()
    useNotesStore.setState({ folders: FOLDERS })
    await openWithKind(user, 'Note')
    expect(screen.getByRole('button', { name: 'Folder: Notes' })).toBeTruthy()
  })

  it('files the new note in the folder picked from the chip', async () => {
    const user = userEvent.setup()
    useNotesStore.setState({ folders: FOLDERS })
    await openWithKind(user, 'Note')
    await user.click(screen.getByRole('button', { name: 'Folder: Notes' }))
    await user.click(screen.getByRole('menuitem', { name: 'Meetings' }))
    expect(screen.getByRole('button', { name: 'Folder: Meetings' })).toBeTruthy()
    await user.type(screen.getByPlaceholderText('Title'), 'Standup{Enter}')
    await waitFor(() => expect(useNotesStore.getState().showQuickCreate).toBe(false))
    expect(invokedWith('terminator.notepad:notes.create')).toEqual([
      { title: 'Standup', body: '', tags: [], folderId: 'f-meetings' },
    ])
  })
}

function quickCreateFolderUnpickingTests() {
  it('takes a picked folder back out with Notes', async () => {
    const user = userEvent.setup()
    useNotesStore.setState({ folders: FOLDERS })
    await openWithKind(user, 'Diagram')
    await user.click(screen.getByRole('button', { name: 'Folder: Notes' }))
    await user.click(screen.getByRole('menuitem', { name: 'Design' }))
    await user.click(screen.getByRole('button', { name: 'Folder: Design' }))
    await user.click(screen.getByRole('menuitem', { name: 'Notes' }))
    await user.click(screen.getByRole('button', { name: /^save/i }))
    await waitFor(() => expect(useNotesStore.getState().showQuickCreate).toBe(false))
    expect(invokedWith('terminator.notepad:diagrams.create')).toEqual([
      { title: 'Untitled diagram', tags: [], folderId: null },
    ])
  })
}

function quickCreateFolderKindTests() {
  it('offers no folder chip when the new item is itself a folder', async () => {
    const user = userEvent.setup()
    useNotesStore.setState({ folders: FOLDERS })
    await openWithKind(user, 'Folder')
    expect(screen.queryByRole('button', { name: /^Folder:/ })).toBeNull()
  })
}
