import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DiffSurface, LaneNote } from '../../src/DiffSurface'
import type { DiffSurfaceHunk, DiffSurfaceLine } from '../../src/DiffSurface'

const CONTEXT: DiffSurfaceLine = {
  type: 'context',
  content: 'const a = 1',
  oldLineNumber: 1,
  newLineNumber: 1,
}
const REMOVED: DiffSurfaceLine = {
  type: 'remove',
  content: 'const b = 2',
  oldLineNumber: 2,
  newLineNumber: null,
}
const ADDED: DiffSurfaceLine = {
  type: 'add',
  content: 'const b = 3',
  oldLineNumber: null,
  newLineNumber: 2,
}
const HUNKS: DiffSurfaceHunk[] = [{ header: '@@ -1,2 +1,2 @@', lines: [CONTEXT, REMOVED, ADDED] }]

/** The text of each cell of each body row, top to bottom; the edge cell has no text. */
function rowTexts(): (string | null)[][] {
  return screen.getAllByRole('row').map((row) =>
    within(row)
      .queryAllByRole('cell')
      .map((cell) => cell.textContent)
  )
}

/** The table row that shows `text`. */
function rowOf(text: string): HTMLElement {
  const row = screen.getAllByRole('row').find((candidate) => candidate.textContent?.includes(text))
  if (!row) throw new Error(`no row shows ${text}`)
  return row
}

describe('DiffSurface unified layout', () => {
  it('draws each line with its edge, old and new numbers, sign and code', () => {
    render(<DiffSurface hunks={HUNKS} />)
    expect(rowTexts()).toEqual([
      ['@@ -1,2 +1,2 @@'],
      ['', '1', '1', ' ', 'const a = 1'],
      ['', '2', '', '-', 'const b = 2'],
      ['', '', '2', '+', 'const b = 3'],
    ])
  })

  it('draws no header row for a hunk with an empty header', () => {
    render(<DiffSurface hunks={[{ header: '', lines: [ADDED] }]} />)
    expect(rowTexts()).toEqual([['', '', '2', '+', 'const b = 3']])
  })

  it('marks the changed words of a line on top of its code', () => {
    const words = [
      { text: 'const b = ', changed: false },
      { text: '3', changed: true },
    ]
    render(<DiffSurface hunks={[{ header: '', lines: [{ ...ADDED, words }] }]} />)
    expect(screen.getByText('3').className).toBe('tmui-diff__word--add')
  })
})

describe('DiffSurface split layout', () => {
  it('pairs a removed line with its added line and shows context on both sides', () => {
    render(<DiffSurface hunks={HUNKS} layout="split" />)
    expect(rowTexts()).toEqual([
      ['@@ -1,2 +1,2 @@'],
      ['', '1', ' ', 'const a = 1', '', '1', ' ', 'const a = 1'],
      ['', '2', '-', 'const b = 2', '', '2', '+', 'const b = 3'],
    ])
  })

  it('leaves the old side empty for an added line with no removed partner', () => {
    render(<DiffSurface hunks={[{ header: '', lines: [ADDED] }]} layout="split" />)
    expect(rowTexts()).toEqual([['', '', '', '', '', '2', '+', 'const b = 3']])
  })

  it('names the two sides in column headers', () => {
    render(<DiffSurface hunks={HUNKS} layout="split" sideLabels={['main', 'feat/subtract']} />)
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent)
    expect(headers).toEqual(['main', 'feat/subtract'])
  })
})

describe('DiffSurface code html', () => {
  it('escapes markup in a line when no toHtml is given', () => {
    const hostile = { ...ADDED, content: '<script>alert(1)</script>' }
    render(<DiffSurface hunks={[{ header: '', lines: [hostile] }]} />)
    expect(screen.getByText('<script>alert(1)</script>').tagName).toBe('PRE')
  })

  it('draws each line through the given toHtml', () => {
    const toHtml = (code: string) => `<b>${code.length}</b>`
    render(<DiffSurface hunks={HUNKS} toHtml={toHtml} />)
    expect(screen.getAllByText('11').map((node) => node.tagName)).toEqual(['B', 'B', 'B'])
  })
})

describe('DiffSurface notes slot', () => {
  const noteOnRemoved = (line: DiffSurfaceLine) =>
    line === REMOVED ? <p>subtract swaps its operands</p> : null

  it('draws a line note as a full-width row right under its line', () => {
    render(<DiffSurface hunks={HUNKS} notesFor={noteOnRemoved} />)
    expect(rowTexts().slice(2, 5)).toEqual([
      ['', '2', '', '-', 'const b = 2'],
      ['subtract swaps its operands'],
      ['', '', '2', '+', 'const b = 3'],
    ])
  })

  it('draws a split line note under the row that holds its line', () => {
    render(<DiffSurface hunks={HUNKS} layout="split" notesFor={noteOnRemoved} />)
    expect(rowTexts().at(-1)).toEqual(['subtract swaps its operands'])
  })
})

describe('DiffSurface caller rows', () => {
  it('draws a caller row above its line', () => {
    const rowBefore = (line: DiffSurfaceLine) => (line === ADDED ? 'Moved from util.ts' : null)
    render(<DiffSurface hunks={HUNKS} rowBefore={rowBefore} />)
    expect(rowTexts().slice(3)).toEqual([['Moved from util.ts'], ['', '', '2', '+', 'const b = 3']])
  })

  it('draws the caller hunk header in place of the header text', () => {
    const hunkHeader = (hunk: DiffSurfaceHunk) => <button>Show 4 lines above {hunk.header}</button>
    render(<DiffSurface hunks={HUNKS} hunkHeader={hunkHeader} />)
    expect(
      within(rowOf('Show 4 lines')).getByRole('button', {
        name: 'Show 4 lines above @@ -1,2 +1,2 @@',
      })
    ).toBeTruthy()
  })
})

describe('DiffSurface gutter and edge', () => {
  it('draws the gutter action in the row of its line', () => {
    const gutterAction = (line: DiffSurfaceLine) => (
      <button aria-label={`Comment on line ${line.newLineNumber ?? line.oldLineNumber}`} />
    )
    render(<DiffSurface hunks={HUNKS} gutterAction={gutterAction} />)
    expect(
      within(rowOf('const b = 3')).getByRole('button', { name: 'Comment on line 2' })
    ).toBeTruthy()
  })

  it.each(['you', 'agent', 'people', 'blocking'] as const)(
    'colours the edge of a %s line with its lane',
    (lane) => {
      render(<DiffSurface hunks={HUNKS} edgeFor={(line) => (line === ADDED ? lane : undefined)} />)
      const [edge] = within(rowOf('const b = 3')).getAllByRole('cell')
      expect(edge.className).toBe(`tmui-diff__edge tmui-diff__edge--${lane}`)
    }
  )

  it('leaves the edge plain on a line with no lane', () => {
    render(<DiffSurface hunks={HUNKS} edgeFor={() => undefined} />)
    const [edge] = within(rowOf('const a = 1')).getAllByRole('cell')
    expect(edge.className).toBe('tmui-diff__edge')
  })
})

describe('DiffSurface line row props', () => {
  it("puts the caller's class, attributes and handlers on the line's row", async () => {
    const entered: number[] = []
    render(
      <DiffSurface
        hunks={HUNKS}
        lineProps={(line) => ({
          className: 'picked',
          'aria-selected': line.type === 'add',
          'data-new-line': String(line.newLineNumber ?? ''),
          onMouseEnter: () => entered.push(line.newLineNumber ?? 0),
        })}
      />
    )
    const row = rowOf('const b = 3')
    await userEvent.setup().hover(row)

    expect([...row.classList]).toEqual(['tmui-diff__line', 'tmui-diff__line--add', 'picked'])
    expect(row.getAttribute('data-new-line')).toBe('2')
    expect(screen.getAllByRole('row', { selected: true })).toEqual([row])
    expect(entered).toContain(2)
  })
})

describe('DiffSurface density', () => {
  it('draws comfortable rows unless asked for compact', () => {
    render(<DiffSurface hunks={HUNKS} />)
    expect(screen.getByRole('table').className).toBe('tmui-diff tmui-diff--unified')
  })

  it('carries compact density for the stylesheet', () => {
    render(<DiffSurface hunks={HUNKS} density="compact" />)
    expect(screen.getByRole('table').className).toBe(
      'tmui-diff tmui-diff--unified tmui-diff--compact'
    )
  })
})

describe('LaneNote', () => {
  it('draws its header, body and actions in the lane it names', () => {
    render(
      <LaneNote
        lane="agent"
        header="Agent · private to you"
        actions={<button>Post as my comment</button>}
      >
        It returns b - a.
      </LaneNote>
    )
    const note = screen.getByRole('note')
    expect(note.getAttribute('data-lane')).toBe('agent')
    expect(within(note).getByText('Agent · private to you')).toBeTruthy()
    expect(within(note).getByText('It returns b - a.')).toBeTruthy()
    expect(within(note).getByRole('button', { name: 'Post as my comment' })).toBeTruthy()
  })
})

describe('DiffSurface word marks', () => {
  it('splits a mark at the tags of highlighted code, never across them', () => {
    const toHtml = () => 'const b = <span class="hljs-number">31</span>'
    const words = [
      { text: 'const b ', changed: false },
      { text: '= 3', changed: true },
      { text: '1', changed: false },
    ]
    const line = { ...ADDED, content: 'const b = 31', words }
    render(<DiffSurface hunks={[{ header: '', lines: [line] }]} toHtml={toHtml} />)
    expect(screen.getByText('=').className).toBe('tmui-diff__word--add')
    expect(screen.getByText('3').className).toBe('tmui-diff__word--add')
    const number = (_: string, node: Element | null) => node?.className === 'hljs-number'
    expect(screen.getByText(number).textContent).toBe('31')
  })
})

describe('DiffSurface word marks, drawn again', () => {
  it('marks only the new words when the same line is drawn with other words', () => {
    const first = [
      { text: 'const b = ', changed: false },
      { text: '3', changed: true },
    ]
    const second = [
      { text: 'const ', changed: false },
      { text: 'b', changed: true },
      { text: ' = 3', changed: false },
    ]
    const hunk = (words: typeof first) => [{ header: '', lines: [{ ...ADDED, words }] }]
    const { rerender } = render(<DiffSurface hunks={hunk(first)} />)
    rerender(<DiffSurface hunks={hunk(second)} />)
    expect(screen.getByText('b').className).toBe('tmui-diff__word--add')
    expect(screen.queryByText('3')).toBeNull()
  })
})
