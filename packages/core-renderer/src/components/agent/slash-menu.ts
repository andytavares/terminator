import type React from 'react'
import { useId, useState } from 'react'
import type { AgentCommand } from './fold-updates'

/** The part typed after `/` while the whole draft is still a command name; null otherwise. */
const typedName = (draft: string): string | null => /^\/(\S*)$/.exec(draft)?.[1] ?? null

/** The commands whose name starts with what is typed after `/`, case ignored, in the agent's order. */
export function commandsMatching(draft: string, commands: AgentCommand[]): AgentCommand[] {
  const typed = typedName(draft)?.toLowerCase()
  if (typed === undefined) return []
  return commands.filter((command) => command.name.toLowerCase().startsWith(typed))
}

/** `/name hint` once the draft is exactly `/name ` for a command that takes input; null otherwise. */
export function commandHint(draft: string, commands: AgentCommand[]): string | null {
  const name = /^\/(\S+) $/.exec(draft)?.[1]
  const hint = commands.find((command) => command.name === name)?.hint ?? null
  return hint === null ? null : `/${name} ${hint}`
}

/** The highlighted row, kept only for the draft it was moved in, so new typing starts at the top. */
function useHighlight(draft: string, count: number) {
  const [moved, setMoved] = useState({ draft: '', index: 0 })
  // The agent can send a shorter list while the draft stays the same.
  const highlight = moved.draft === draft && moved.index < count ? moved.index : 0
  const move = (step: number): void =>
    setMoved({ draft, index: (highlight + step + count) % count })
  return { highlight, move }
}

/** Runs the key's action, if it has one; false lets the key through to the composer. */
const keyHandler =
  (keys: Record<string, () => void>) =>
  (e: React.KeyboardEvent): boolean => {
    // Cmd/Ctrl+Enter steers and Shift+Enter adds a line, menu or not.
    const modified = e.metaKey || e.ctrlKey || e.shiftKey
    const action = modified && e.key === 'Enter' ? undefined : keys[e.key]
    if (action === undefined) return false
    e.preventDefault()
    action()
    return true
  }

/** The `/` menu of the agent's skills and commands: what it lists, and the keys that drive it. */
export function useSlashMenu(
  draft: string,
  commands: AgentCommand[],
  setDraft: (draft: string) => void
) {
  const id = useId()
  const [closedFor, setClosedFor] = useState<string | null>(null)
  const matches = closedFor === draft ? [] : commandsMatching(draft, commands)
  const { highlight, move } = useHighlight(draft, matches.length)
  const pick = (index: number): void => setDraft(`/${matches[index].name} `)
  const keys: Record<string, () => void> = {
    ArrowDown: () => move(1),
    ArrowUp: () => move(-1),
    Tab: () => pick(highlight),
    Enter: () => pick(highlight),
    Escape: () => setClosedFor(draft),
  }
  const onKeyDown = keyHandler(matches.length > 0 ? keys : {})
  const options = matches.map(({ name, description, hint }, i) => ({
    id: `${id}-${i}`,
    name,
    description,
    hint: hint ?? undefined,
  }))
  return { id, open: matches.length > 0, options, highlight, onPick: pick, onKeyDown }
}
