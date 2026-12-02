import { create } from 'zustand'

/** A page of the Settings panel. */
export type SettingsSection = 'global' | 'workspace' | 'integrations' | 'extensions'

// The Settings panel: closed (null) or open on a section. A store, not shell state, so the
// sidebar can open Workspace Settings for a workspace row.
export const useSettingsPanel = create<{
  section: SettingsSection | null
  open: (section?: SettingsSection) => void
  close: () => void
}>((set) => ({
  section: null,
  open: (section = 'global') => set({ section }),
  close: () => set({ section: null }),
}))
