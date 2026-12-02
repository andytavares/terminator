import { create } from 'zustand'

/** A page of the Settings panel. */
export type SettingsSection = 'global' | 'workspace' | 'integrations' | 'extensions'

// The Settings panel: closed (null) or open on a section. A store, not shell state, so the
// sidebar can open Workspace Settings for a workspace row. `workspaceId` names that row's
// workspace, so opening it does not change the active workspace and drop the open branch.
export const useSettingsPanel = create<{
  section: SettingsSection | null
  workspaceId: string | null
  open: (section?: SettingsSection, workspaceId?: string) => void
  close: () => void
}>((set) => ({
  section: null,
  workspaceId: null,
  open: (section = 'global', workspaceId) => set({ section, workspaceId: workspaceId ?? null }),
  close: () => set({ section: null, workspaceId: null }),
}))
