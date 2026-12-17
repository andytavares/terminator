import { create } from 'zustand'
import { useNavigationStore } from './navigation.store'

/** A page of the Settings panel. `global` is Appearance, the page it opens on. */
export type SettingsSection =
  'global' | 'terminal' | 'interface' | 'workspace' | 'integrations' | 'extensions'

// The Settings panel: closed (null) or open on a section. A store, not shell state, so the
// sidebar can open This workspace for a workspace row. `workspaceId` names that row's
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

/** Settings covers the stage, so a move to anything else the main area shows leaves it.
 * Returns the function that stops listening. */
export function closeSettingsOnNavigation(): () => void {
  return useNavigationStore.subscribe((now, before) => {
    if (now.cursor !== before.cursor || now.entries !== before.entries) {
      useSettingsPanel.getState().close()
    }
  })
}
