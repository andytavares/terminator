import { create } from 'zustand'

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

interface EditorState {
  activeNoteId: string | null
  bodyDraft: string
  isDirty: boolean
  saveStatus: SaveStatus
  previewMode: boolean
  /** Document offset at the top of the editor's visible area, for the outline. */
  readingPos: number
  setActiveNote: (id: string, body: string) => void
  markDirty: (body: string) => void
  markSaving: () => void
  markSaved: () => void
  markError: () => void
  setPreviewMode: (previewMode: boolean) => void
  setReadingPos: (readingPos: number) => void
}

export const useEditorStore = create<EditorState>((set) => ({
  activeNoteId: null,
  bodyDraft: '',
  isDirty: false,
  saveStatus: 'idle',
  previewMode: true,
  readingPos: 0,
  setActiveNote: (id, body) =>
    set({ activeNoteId: id, bodyDraft: body, isDirty: false, saveStatus: 'idle', readingPos: 0 }),
  markDirty: (body) => set({ bodyDraft: body, isDirty: true }),
  markSaving: () => set({ saveStatus: 'saving' }),
  markSaved: () => set({ saveStatus: 'saved', isDirty: false }),
  markError: () => set({ saveStatus: 'error' }),
  setPreviewMode: (previewMode) => set({ previewMode }),
  setReadingPos: (readingPos) => set({ readingPos }),
}))
