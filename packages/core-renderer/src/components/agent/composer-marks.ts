import type { AgentCommand } from './fold-updates'

/** A run of the draft and how the composer marks it. Together the runs spell the draft. */
export interface ComposerSegment {
  kind:
    | 'plain'
    | 'skill'
    | 'code'
    | 'fence'
    | 'block'
    | 'syntax'
    | 'strong'
    | 'emphasis'
    | 'strike'
    | 'heading'
    | 'quote'
    | 'link'
  text: string
}

type MarkKind = ComposerSegment['kind']

const FENCE = /^```/
const INLINE_CODE = /`[^`\n]+`/g
const LEADING_COMMAND = /^\/(\S+)(?=\s|$)/

const LINE_MARKERS: { pattern: RegExp; kind: MarkKind }[] = [
  { pattern: /^#{1,6} /, kind: 'heading' },
  { pattern: /^> /, kind: 'quote' },
  { pattern: /^[ \t]*(?:[-*+]|\d+\.) /, kind: 'plain' },
]

/** Each pattern has three groups, the opening delimiter, the text and the closing delimiter. */
const INLINE_MARKS: { pattern: RegExp; kind: MarkKind }[] = [
  { pattern: /(\[)([^\]\n]+)(\]\([^)\s]*\))/, kind: 'link' },
  { pattern: /(\*\*)(\S(?:.*?\S)?)(\*\*)/, kind: 'strong' },
  { pattern: /(?<!\w)(__)(\S(?:.*?\S)?)(__)(?!\w)/, kind: 'strong' },
  { pattern: /(~~)(\S(?:.*?\S)?)(~~)/, kind: 'strike' },
  { pattern: /(\*)([^\s*](?:.*?[^\s*])?)(\*)/, kind: 'emphasis' },
  { pattern: /(?<!\w)(_)(\S(?:.*?\S)?)(_)(?!\w)/, kind: 'emphasis' },
]
const INLINE_MARK = new RegExp(INLINE_MARKS.map((mark) => mark.pattern.source).join('|'), 'g')

/** The known command that starts the draft, as `/name`; the agent runs only a leading one. */
function leadingSkill(draft: string, commands: AgentCommand[]): string | null {
  const name = LEADING_COMMAND.exec(draft)?.[1]
  return commands.some((command) => command.name === name) ? `/${name}` : null
}

function inlineMark(match: RegExpExecArray): ComposerSegment[] {
  const rule = INLINE_MARKS.findIndex((_, index) => match[index * 3 + 2] !== undefined)
  const [open, text, close] = match.slice(rule * 3 + 1, rule * 3 + 4)
  return [
    { kind: 'syntax', text: open },
    { kind: INLINE_MARKS[rule].kind, text },
    { kind: 'syntax', text: close },
  ]
}

function styledSegments(text: string, kind: MarkKind): ComposerSegment[] {
  const segments: ComposerSegment[] = []
  let from = 0
  for (const match of text.matchAll(INLINE_MARK)) {
    segments.push({ kind, text: text.slice(from, match.index) }, ...inlineMark(match))
    from = match.index + match[0].length
  }
  segments.push({ kind, text: text.slice(from) })
  return segments
}

function inlineSegments(line: string, kind: MarkKind): ComposerSegment[] {
  const segments: ComposerSegment[] = []
  let from = 0
  for (const match of line.matchAll(INLINE_CODE)) {
    segments.push(...styledSegments(line.slice(from, match.index), kind))
    segments.push({ kind: 'code', text: match[0] })
    from = match.index + match[0].length
  }
  segments.push(...styledSegments(line.slice(from), kind))
  return segments
}

/** A line without its newline: a heading, quote or list marker at its start, then the inline marks. */
function markedLine(line: string): ComposerSegment[] {
  for (const { pattern, kind } of LINE_MARKERS) {
    const marker = pattern.exec(line)?.[0]
    if (marker)
      return [{ kind: 'syntax', text: marker }, ...inlineSegments(line.slice(marker.length), kind)]
  }
  return inlineSegments(line, 'plain')
}

function textLineSegments(line: string): ComposerSegment[] {
  const body = line.replace(/\n$/, '')
  return [...markedLine(body), { kind: 'plain', text: line.slice(body.length) }]
}

/** Each line with its own newline: fence lines, the code between them, and text with its marks. */
function lineSegments(draft: string): ComposerSegment[] {
  let inFence = false
  return draft.split(/(?<=\n)/).flatMap((line): ComposerSegment[] => {
    if (FENCE.test(line)) {
      inFence = !inFence
      return [{ kind: 'fence', text: line }]
    }
    return inFence ? [{ kind: 'block', text: line }] : textLineSegments(line)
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

/** The draft as marked runs: a known leading skill, inline code, fenced code and Markdown. */
export function composerMarks(draft: string, commands: AgentCommand[]): ComposerSegment[] {
  const skill = leadingSkill(draft, commands)
  if (skill === null) return joined(lineSegments(draft))
  // The rest of the skill's line is its input, not a line start, so it gets no heading or list marker.
  const rest = draft.slice(skill.length)
  const lineEnd = rest.indexOf('\n') + 1 || rest.length
  return joined([
    { kind: 'skill', text: skill },
    ...inlineSegments(rest.slice(0, lineEnd), 'plain'),
    ...lineSegments(rest.slice(lineEnd)),
  ])
}
