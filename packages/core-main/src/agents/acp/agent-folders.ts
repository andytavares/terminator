import { realpathSync } from 'node:fs'
import type { AgentConfigOption } from '@terminator/extension-sdk'

/** Where two spellings of a folder meet; a folder that is gone keeps its own spelling. */
export function canonical(folder: string): string {
  try {
    return realpathSync(folder)
  } catch {
    return folder
  }
}

/** The list without repeats and without `cwd`, each folder in the spelling it came in. */
export function normalizedFolders(cwd: string, folders: string[]): string[] {
  const seen = new Set([canonical(cwd)])
  return folders.filter((folder) => {
    const key = canonical(folder)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** The folders `wanted` adds to `current`, and those it takes away. */
export function changedFolders(
  current: string[],
  wanted: string[]
): { added: string[]; removed: string[] } {
  const keys = (folders: string[]) => new Set(folders.map(canonical))
  const [before, after] = [keys(current), keys(wanted)]
  return {
    added: wanted.filter((folder) => !before.has(canonical(folder))),
    removed: current.filter((folder) => !after.has(canonical(folder))),
  }
}

/** `a`, `a and b`, `a, b and c`. */
function listOf(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** What the conversation says after the folders changed; its own paragraph after any message. */
export function foldersNotice(added: string[], removed: string[]): string | null {
  if (added.length > 0) {
    return `\n\n${listOf(added)} added. The agent keeps this conversation and can now work there too.`
  }
  if (removed.length > 0)
    return `\n\n${listOf(removed)} removed. The agent keeps this conversation.`
  return null
}

/** The value `before` held, when `current` holds another one the agent still offers. */
export function valueToRestore(
  before: AgentConfigOption,
  current: AgentConfigOption[]
): string | null {
  const now = current.find((option) => option.id === before.id)
  const offered = now?.options.some((choice) => choice.value === before.currentValue)
  return offered && now?.currentValue !== before.currentValue ? before.currentValue : null
}
