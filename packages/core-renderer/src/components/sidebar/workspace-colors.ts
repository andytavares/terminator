// Preset accent colors a user can pick for a workspace. These are intentional
// brand-ish swatch values (not theme tokens) and are shared by the create and
// edit dialogs so the palette can never drift between the two.
export const WORKSPACE_PRESET_COLORS = [
  '#4A90E2',
  '#50C878',
  '#FF6B6B',
  '#FFA500',
  '#20B2AA',
  '#FF69B4',
  '#3CB371',
  '#DC143C',
  // Last because they sit close to the indigo accent.
  '#7B68EE',
  '#9370DB',
] as const

/** The preset a new workspace starts with: the next one in order, so neighbours differ. */
export function nextPresetColor(workspaceCount: number): string {
  return WORKSPACE_PRESET_COLORS[workspaceCount % WORKSPACE_PRESET_COLORS.length]
}
