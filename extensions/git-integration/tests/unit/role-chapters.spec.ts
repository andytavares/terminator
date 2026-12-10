import { describe, it, expect } from 'vitest'
import { roleChaptersOf } from '../../src/review/role-chapters'
import type { PrChangedFile, ReadingStep } from '../../src/schemas/pr-review.schema'

function file(path: string): PrChangedFile {
  return {
    path,
    changeType: 'modified',
    additions: 10,
    deletions: 2,
    isBinary: false,
    whyHere: '',
    churn90d: null,
    blastRadius: null,
    hunkCount: 1,
    role: 'core',
  }
}

/** The reading step at position `n` for `path`. */
function step(
  n: number,
  path: string,
  text: { reason?: string; symbol?: string } = {}
): ReadingStep {
  return { step: n, path, symbol: text.symbol ?? null, reason: text.reason ?? '', uses: [] }
}

/** A step that uses a symbol the PR defines in `definedInPath`. */
function stepUsing(n: number, path: string, definedInPath: string): ReadingStep {
  const uses = [{ symbol: 'x', definedInStep: 1, definedInPath }]
  return { ...step(n, path), uses }
}

const gitattributes = ''

describe('roleChaptersOf — sections', () => {
  it('makes one chapter per non-empty role, in role order, named for the role', () => {
    const files = ['package-lock.json', 'docs/a.md', 'tests/a.spec.ts', 'src/b.ts', 'src/a.ts']
    const steps = [step(1, 'src/a.ts'), stepUsing(2, 'src/b.ts', 'src/a.ts')]
    const chapters = roleChaptersOf(files.map(file), { steps, gitattributes })
    expect(chapters.map((c) => [c.id, c.name, c.role])).toEqual([
      ['chapter:core', 'Core change', 'core'],
      ['chapter:supporting', 'Supporting', 'supporting'],
      ['chapter:test', 'Tests', 'test'],
      ['chapter:docs', 'Docs', 'docs'],
      ['chapter:generated', 'Generated', 'generated'],
    ])
  })

  it('returns no chapters for no files', () => {
    expect(roleChaptersOf([], { steps: [], gitattributes })).toEqual([])
  })
})

describe('roleChaptersOf — files', () => {
  it('sets the role on each file and the step reason as its whyHere', () => {
    const steps = [step(1, 'src/a.ts', { reason: 'Defines a' })]
    const [chapter] = roleChaptersOf([file('src/a.ts')], { steps, gitattributes })
    expect(chapter.files.map((f) => [f.role, f.whyHere])).toEqual([['core', 'Defines a']])
  })

  it('orders files by step and keeps files without a step after them, in their old order', () => {
    const files = ['src/z.ts', 'src/b.ts', 'src/y.ts', 'src/a.ts'].map(file)
    const steps = [step(1, 'src/a.ts'), step(2, 'src/b.ts')]
    const chapters = roleChaptersOf(files, { steps, gitattributes })
    expect(chapters.flatMap((c) => c.files.map((f) => f.path))).toEqual([
      'src/a.ts',
      'src/b.ts',
      'src/z.ts',
      'src/y.ts',
    ])
  })
})

describe('roleChaptersOf — summary', () => {
  it('names at most three symbols and counts the rest', () => {
    const paths = ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'src/e.ts']
    const steps = paths.map((p, i) => step(i + 1, p, { symbol: `s${i + 1}` }))
    const [core] = roleChaptersOf(paths.map(file), { steps, gitattributes })
    expect(core.summary).toBe('Changes s1, s2, s3 and 2 more')
  })

  it('names two symbols with "and"', () => {
    const steps = [
      step(1, 'src/a.ts', { symbol: 'markViewed' }),
      step(2, 'src/b.ts', { symbol: 'viewAll' }),
    ]
    const [core] = roleChaptersOf([file('src/a.ts'), file('src/b.ts')], { steps, gitattributes })
    expect(core.summary).toBe('Changes markViewed and viewAll')
  })

  it('gives no summary when no step names a symbol', () => {
    const [docs] = roleChaptersOf([file('docs/guide.md')], {
      steps: [step(1, 'docs/guide.md')],
      gitattributes,
    })
    expect(docs.summary).toBeUndefined()
  })
})
