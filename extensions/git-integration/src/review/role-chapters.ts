import { fileRolesOf } from './file-roles.js'
import type { Chapter, FileRole, PrChangedFile, ReadingStep } from '../schemas/pr-review.schema'

const CHAPTER_NAMES: Record<FileRole, string> = {
  core: 'Core change',
  supporting: 'Supporting',
  test: 'Tests',
  docs: 'Docs',
  generated: 'Generated',
}

const NAMED_SYMBOLS = 3

/** "a", "a and b", "a, b and c", "a, b, c and 2 more". */
function symbolList(symbols: string[]): string {
  const named = symbols.slice(0, NAMED_SYMBOLS)
  const rest = symbols.length - named.length
  if (rest > 0) return `${named.join(', ')} and ${rest} more`
  if (named.length === 1) return named[0]
  return `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`
}

/** One line on what the chapter changes: the symbols its steps change. */
function chapterSummary(
  files: PrChangedFile[],
  stepOf: Map<string, ReadingStep>
): string | undefined {
  const symbols = [...new Set(files.map((f) => stepOf.get(f.path)?.symbol ?? null))].filter(
    (symbol): symbol is string => symbol !== null
  )
  return symbols.length > 0 ? `Changes ${symbolList(symbols)}` : undefined
}

/** Files in reading-step order; files with no step keep their order after the rest. */
function inReadingOrder(files: PrChangedFile[], stepOf: Map<string, ReadingStep>): PrChangedFile[] {
  const stepNumber = (path: string) => stepOf.get(path)?.step ?? Number.POSITIVE_INFINITY
  return files
    .map((file, index) => ({ file, index }))
    .sort((a, b) => stepNumber(a.file.path) - stepNumber(b.file.path) || a.index - b.index)
    .map(({ file }) => {
      const step = stepOf.get(file.path)
      return step ? { ...file, whyHere: step.reason } : file
    })
}

/** The PR as one chapter per non-empty file role, in the order of CHAPTER_NAMES. */
export function roleChaptersOf(
  files: PrChangedFile[],
  input: { steps: ReadingStep[]; gitattributes: string }
): Chapter[] {
  const roles = fileRolesOf(
    files.map((f) => f.path),
    input
  )
  const stepOf = new Map(input.steps.map((step) => [step.path, step]))
  const chapters: Chapter[] = []
  for (const role of Object.keys(CHAPTER_NAMES) as FileRole[]) {
    const inRole = files.filter((f) => roles.get(f.path) === role).map((f) => ({ ...f, role }))
    if (inRole.length === 0) continue
    const sorted = inReadingOrder(inRole, stepOf)
    chapters.push({
      id: `chapter:${role}`,
      name: CHAPTER_NAMES[role],
      role,
      files: sorted,
      status: 'not-started',
      summary: chapterSummary(sorted, stepOf),
    })
  }
  return chapters
}
