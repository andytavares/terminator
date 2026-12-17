import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Vitest empties imported stylesheets, so the rule is read from the file itself. The reading
// column sits between the note list and the rail: a fixed width there overruns it at 1024px.

const CSS = readFileSync(join(__dirname, '../../../src/components/notepad.css'), 'utf8')
const EDITOR_COLUMN = '.notepad-view__editor-wrap .notepad-editor-cm .cm-content'

function declarationsOf(selector: string): Record<string, string> {
  const start = CSS.indexOf(`${selector} {`)
  const body = CSS.slice(CSS.indexOf('{', start) + 1, CSS.indexOf('}', start))
  return Object.fromEntries(
    body
      .split(';')
      .map((line) => line.split(':').map((part) => part.trim()))
      .filter(([property, value]) => property && value)
  )
}

describe('the note editor column', () => {
  it('fills its column up to 620px, padding included, and never overruns it', () => {
    const column = declarationsOf(EDITOR_COLUMN)
    expect(column).toMatchObject({
      width: '100%',
      'max-width': '620px',
      'box-sizing': 'border-box',
    })
  })
})
