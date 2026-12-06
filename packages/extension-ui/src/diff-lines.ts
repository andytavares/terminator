import type { DiffSurfaceHunk, DiffSurfaceLine } from './DiffSurface'

/** Longest-common-subsequence lengths: `lcs[i][j]` is for the tails `a[i..]` and `b[j..]`. */
function lcsTable(a: string[], b: string[]): number[][] {
  // shortcut: O(n*m) table, capped by MAX_COMPARED_CELLS; a Myers diff would compare larger files.
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }
  return lcs
}

/** The lines of a whole-file diff. */
function lineDiffOps(a: string[], b: string[]): DiffSurfaceLine[] {
  const lcs = lcsTable(a, b)
  const lines: DiffSurfaceLine[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    const removeNext = j >= b.length || (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1])
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ type: 'context', content: a[i], oldLineNumber: ++i, newLineNumber: ++j })
    } else if (removeNext) {
      lines.push({ type: 'remove', content: a[i], oldLineNumber: ++i, newLineNumber: null })
    } else {
      lines.push({ type: 'add', content: b[j], oldLineNumber: null, newLineNumber: ++j })
    }
  }
  return lines
}

/** The lines of a change from its old and new text. `null` old text shows every line as added;
 *  it does not mean a new file (an agent sends it for an inserted snippet too). */
export function linesFromTexts(oldText: string | null, newText: string): DiffSurfaceLine[] {
  // A final newline ends the last line; it does not start another one.
  const split = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'))
  const before = oldText === null ? [] : split(oldText)
  const after = split(newText)
  if (before.length * after.length > MAX_COMPARED_CELLS) return replacedWhole(before, after)
  return lineDiffOps(before, after)
}

/** Past this many line pairs the table costs too much for a view; ~700 lines against ~700. */
const MAX_COMPARED_CELLS = 500_000

/** Every old line removed, then every new line added: what a change too large to compare shows. */
function replacedWhole(before: string[], after: string[]): DiffSurfaceLine[] {
  return [
    ...before.map((content, i) => ({
      type: 'remove' as const,
      content,
      oldLineNumber: i + 1,
      newLineNumber: null,
    })),
    ...after.map((content, i) => ({
      type: 'add' as const,
      content,
      oldLineNumber: null,
      newLineNumber: i + 1,
    })),
  ]
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

const LINE_TYPE: Record<string, DiffSurfaceLine['type']> = {
  ' ': 'context',
  '-': 'remove',
  '+': 'add',
}

/** The hunk being read and the next line number on each side. */
interface HunkCursor {
  hunk: DiffSurfaceHunk
  oldLine: number
  newLine: number
  // Lines the header says are left on each side; at zero the hunk has ended.
  oldLeft: number
  newLeft: number
}

function lineAt(cursor: HunkCursor, type: DiffSurfaceLine['type'], content: string) {
  const onOld = type !== 'add'
  const onNew = type !== 'remove'
  cursor.hunk.lines.push({
    type,
    content,
    oldLineNumber: onOld ? cursor.oldLine++ : null,
    newLineNumber: onNew ? cursor.newLine++ : null,
  })
  if (onOld) cursor.oldLeft--
  if (onNew) cursor.newLeft--
}

/** A cursor at the start of the hunk a header opens. */
function openHunk(raw: string, header: RegExpExecArray): HunkCursor {
  return {
    hunk: { header: raw, lines: [] },
    oldLine: +header[1],
    newLine: +header[3],
    oldLeft: +(header[2] ?? 1),
    newLeft: +(header[4] ?? 1),
  }
}

function hunkIsOpen(cursor: HunkCursor | null): cursor is HunkCursor {
  return cursor !== null && (cursor.oldLeft > 0 || cursor.newLeft > 0)
}

/** The hunks of unified diff text, such as `git diff` prints. Lines above the first hunk header,
 *  such as the file header, are left out. */
export function hunksFromUnifiedDiff(text: string): DiffSurfaceHunk[] {
  const hunks: DiffSurfaceHunk[] = []
  let cursor: HunkCursor | null = null
  for (const raw of text.split('\n')) {
    const header = HUNK_HEADER.exec(raw)
    if (header) {
      cursor = openHunk(raw, header)
      hunks.push(cursor.hunk)
      continue
    }
    const type = LINE_TYPE[raw[0]]
    if (type && hunkIsOpen(cursor)) lineAt(cursor, type, raw.slice(1))
  }
  return hunks
}
