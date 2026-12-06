import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { hunksFromUnifiedDiff, linesFromTexts } from '../../src/diff-lines'

describe('linesFromTexts', () => {
  it('does not count the end of the last line as a line of its own', () => {
    expect(linesFromTexts(null, 'only\n')).toEqual([
      { type: 'add', content: 'only', oldLineNumber: null, newLineNumber: 1 },
    ])
  })

  it('marks every line added when there is no old text', () => {
    expect(linesFromTexts(null, 'a\nb')).toEqual([
      { type: 'add', content: 'a', oldLineNumber: null, newLineNumber: 1 },
      { type: 'add', content: 'b', oldLineNumber: null, newLineNumber: 2 },
    ])
  })

  it('shows only removed lines when the new text is empty', () => {
    expect(linesFromTexts('a\nb', '')).toEqual([
      { type: 'remove', content: 'a', oldLineNumber: 1, newLineNumber: null },
      { type: 'remove', content: 'b', oldLineNumber: 2, newLineNumber: null },
    ])
  })

  it('marks a changed middle line removed then added', () => {
    expect(linesFromTexts('a\nb\nc', 'a\nB\nc')).toEqual([
      { type: 'context', content: 'a', oldLineNumber: 1, newLineNumber: 1 },
      { type: 'remove', content: 'b', oldLineNumber: 2, newLineNumber: null },
      { type: 'add', content: 'B', oldLineNumber: null, newLineNumber: 2 },
      { type: 'context', content: 'c', oldLineNumber: 3, newLineNumber: 3 },
    ])
  })
})

describe('linesFromTexts — a large change', () => {
  it('shows a change too large to compare line by line as removed then added, at once', () => {
    // Every other line is shared: compared line by line, those would show as unchanged context.
    const old = Array.from({ length: 2000 }, (_, i) => (i % 2 ? `shared ${i}` : `old ${i}`))
    const next = Array.from({ length: 2000 }, (_, i) => (i % 2 ? `shared ${i}` : `new ${i}`))
    const lines = linesFromTexts(old.join('\n'), next.join('\n'))
    expect(lines).toHaveLength(4000)
    expect(lines.slice(0, 2000).every((line) => line.type === 'remove')).toBe(true)
    expect(lines.slice(2000).every((line) => line.type === 'add')).toBe(true)
  })
})

describe('hunksFromUnifiedDiff', () => {
  it('numbers each hunk from its header and skips the file header above it', () => {
    const text = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -4,2 +4,2 @@ export function sum',
      ' const a = 1',
      '-const b = 2',
      '+const b = 3',
      '@@ -20 +20,2 @@',
      '+return a',
    ].join('\n')
    expect(hunksFromUnifiedDiff(text)).toEqual([
      {
        header: '@@ -4,2 +4,2 @@ export function sum',
        lines: [
          { type: 'context', content: 'const a = 1', oldLineNumber: 4, newLineNumber: 4 },
          { type: 'remove', content: 'const b = 2', oldLineNumber: 5, newLineNumber: null },
          { type: 'add', content: 'const b = 3', oldLineNumber: null, newLineNumber: 5 },
        ],
      },
      {
        header: '@@ -20 +20,2 @@',
        lines: [{ type: 'add', content: 'return a', oldLineNumber: null, newLineNumber: 20 }],
      },
    ])
  })
})

describe('hunksFromUnifiedDiff — two files', () => {
  it('ends a hunk at its line counts, so the next file header is not read as lines', () => {
    const text = [
      '@@ -1,2 +1,2 @@',
      '-old',
      '+new',
      ' same',
      'diff --git a/src/b.ts b/src/b.ts',
      '--- a/src/b.ts',
      '+++ b/src/b.ts',
      '@@ -7 +7 @@',
      '-b',
      '+B',
    ].join('\n')
    expect(
      hunksFromUnifiedDiff(text).map((hunk) => hunk.lines.map((line) => line.content))
    ).toEqual([
      ['old', 'new', 'same'],
      ['b', 'B'],
    ])
  })
})

describe('hunksFromUnifiedDiff text', () => {
  it('leaves out the no-newline marker, which is not a line of the file', () => {
    const text = '@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b'
    expect(hunksFromUnifiedDiff(text)[0].lines.map((line) => line.content)).toEqual(['a', 'b'])
  })

  it('finds no hunks in text without a hunk header', () => {
    expect(hunksFromUnifiedDiff('Error: Process failed to launch!')).toEqual([])
  })
})

describe('diff surface styles', () => {
  it('take every colour from a token, so the checked AA contrast of the tokens holds', () => {
    const css = readFileSync(new URL('../../src/extension-ui.css', import.meta.url), 'utf8')
    const surfaceCss = css.slice(css.indexOf('/* ── Diff surface'), css.indexOf('/* ── Lane note'))
    expect(surfaceCss).toContain('.tmui-diff')
    expect(surfaceCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/)
  })
})
