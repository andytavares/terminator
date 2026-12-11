import type { AgentCommand } from './fold-updates'

/** A run of the draft and how the composer marks it. Together the runs spell the draft. */
export interface ComposerSegment {
  kind: 'plain' | 'skill' | 'code' | 'fence' | 'block'
  text: string
}

const FENCE = /^```/
const INLINE_CODE = /`[^`\n]+`/g
const LEADING_COMMAND = /^\/(\S+)(?=\s|$)/

/** The known command that starts the draft, as `/name`; the agent runs only a leading one. */
function leadingSkill(draft: string, commands: AgentCommand[]): string | null {
  const name = LEADING_COMMAND.exec(draft)?.[1]
  return commands.some((command) => command.name === name) ? `/${name}` : null
}

function inlineSegments(line: string): ComposerSegment[] {
  const segments: ComposerSegment[] = []
  let from = 0
  for (const match of line.matchAll(INLINE_CODE)) {
    segments.push({ kind: 'plain', text: line.slice(from, match.index) })
    segments.push({ kind: 'code', text: match[0] })
    from = match.index + match[0].length
  }
  segments.push({ kind: 'plain', text: line.slice(from) })
  return segments
}

/** Each line with its own newline: fence lines, the code between them, and text with inline code. */
function lineSegments(draft: string): ComposerSegment[] {
  let inFence = false
  return draft.split(/(?<=\n)/).flatMap((line): ComposerSegment[] => {
    if (FENCE.test(line)) {
      inFence = !inFence
      return [{ kind: 'fence', text: line }]
    }
    return inFence ? [{ kind: 'block', text: line }] : inlineSegments(line)
  })
}

function joined(segments: ComposerSegment[]): ComposerSegment[] {
  return segments.reduce<ComposerSegment[]>((runs, segment) => {
    const last = runs[runs.length - 1]
    if (segment.text === '') return runs
    if (last?.kind === segment.kind) last.text += segment.text
    else runs.push({ ...segment })
    return runs
  }, [])
}

/** The draft as marked runs: a known leading skill, inline code, and fenced code. */
export function composerMarks(draft: string, commands: AgentCommand[]): ComposerSegment[] {
  const skill = leadingSkill(draft, commands)
  if (skill === null) return joined(lineSegments(draft))
  const rest = lineSegments(draft.slice(skill.length))
  return joined([{ kind: 'skill', text: skill }, ...rest])
}
