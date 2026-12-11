import { CachedStore } from './cached-store.js'
import {
  DEFAULT_GLOBAL_SETTINGS,
  GlobalSettingsSchema,
  WorkspaceSettingsSchema,
  type GlobalSettings,
  type WorkspaceSettings,
} from '../../../core-shared/src/schemas/settings.schema.js'

type StoreSchema = {
  global: GlobalSettings
  workspaces: Record<string, WorkspaceSettings>
}

const store = new CachedStore<StoreSchema>({
  name: 'settings',
  defaults: {
    global: DEFAULT_GLOBAL_SETTINGS,
    workspaces: {},
  },
})

export function getGlobalSettings(): GlobalSettings {
  // Always normalize against defaults so schema migrations don't surface missing fields
  return renameAlertOverride(
    deepMerge(DEFAULT_GLOBAL_SETTINGS, store.get('global') as Partial<GlobalSettings>)
  )
}

/** `scheduledRunAlert` became `claudeAlert`; the next settings write stores the new key. */
function renameAlertOverride(settings: GlobalSettings): GlobalSettings {
  const { scheduledRunAlert, ...overrides } = settings.notifications.overrides
  if (!scheduledRunAlert) return settings
  overrides.claudeAlert ??= scheduledRunAlert
  return { ...settings, notifications: { ...settings.notifications, overrides } }
}

/** Throws a ZodError, and stores nothing, when the merged settings break the schema. */
export function updateGlobalSettings(patch: unknown): GlobalSettings {
  const current = getGlobalSettings()
  const merged = GlobalSettingsSchema.parse(deepMerge(current, patch as Partial<GlobalSettings>))
  store.set('global', merged)
  return merged
}

export function getWorkspaceSettings(workspaceId: string): WorkspaceSettings {
  const workspaces = store.get('workspaces')
  return workspaces[workspaceId] ?? { workspaceId, overrides: {}, extensions: {} }
}

/** Throws a ZodError, and stores nothing, when the merged override breaks the schema. */
export function updateWorkspaceSettings(workspaceId: string, patch: unknown): WorkspaceSettings {
  const workspaces = store.get('workspaces')
  const current = workspaces[workspaceId] ?? { workspaceId, overrides: {}, extensions: {} }
  // A workspace's environments sit beside its overrides and are replaced whole.
  const { environments, ...rest } = (patch as Record<string, unknown>) ?? {}
  const overrides = WorkspaceSettingsSchema.shape.overrides.parse(
    mergeOverrides(current.overrides ?? {}, rest)
  )
  const updated: WorkspaceSettings = { ...current, overrides }
  if (environments !== undefined) {
    updated.environments = WorkspaceSettingsSchema.shape.environments.parse(environments)
  }
  store.set('workspaces', { ...workspaces, [workspaceId]: updated })
  return updated
}

/** The values each workspace sets for itself, by workspace id, then extension id, then key. */
export function listWorkspaceExtensionSettings(): Record<string, WorkspaceSettings['extensions']> {
  const workspaces = store.get('workspaces')
  return Object.fromEntries(
    Object.entries(workspaces).map(([id, settings]) => [id, settings.extensions ?? {}])
  )
}

/** One extension setting's value in one workspace; no value hands it back to the global one. */
export interface WorkspaceExtensionSettingChange {
  extensionId: string
  key: string
  value?: unknown
}

export function writeWorkspaceExtensionSetting(
  workspaceId: string,
  change: WorkspaceExtensionSettingChange
): WorkspaceSettings {
  const current = getWorkspaceSettings(workspaceId)
  const { extensionId, key, value } = change
  const own = mergeOverrides(current.extensions?.[extensionId] ?? {}, { [key]: value })
  const updated: WorkspaceSettings = {
    ...current,
    extensions: { ...current.extensions, [extensionId]: own as Record<string, unknown> },
  }
  store.set('workspaces', { ...store.get('workspaces'), [workspaceId]: updated })
  return updated
}

function deepMerge<T>(target: T, source: Partial<T>): T {
  const result = { ...target }
  for (const key in source) {
    const val = source[key]
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      result[key] = deepMerge(result[key] as object, val as object) as T[typeof key]
    } else if (val !== undefined) {
      result[key] = val as T[typeof key]
    }
  }
  return result
}

/** Like deepMerge, except that a key the patch sets to undefined is removed: that is how "Use
 * global default" hands a setting back to the global value. */
function mergeOverrides(target: object, patch: Record<string, unknown>): object {
  const result: Record<string, unknown> = { ...target }
  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined) delete result[key]
    else if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      result[key] = mergeOverrides((result[key] as object) ?? {}, val as Record<string, unknown>)
    } else result[key] = val
  }
  return result
}
