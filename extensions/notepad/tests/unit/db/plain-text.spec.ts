import { describe, it, expect } from 'vitest'
import { notePreview, plainMarkdown } from '../../../src/db/plain-text'

describe('plainMarkdown', () => {
  it('drops heading, emphasis, list and quote markers and keeps the words', () => {
    const body = '## Goals\n- Stop **one** tenant\n> keep `p99` _low_'
    expect(plainMarkdown(body)).toBe('Goals Stop one tenant keep p99 low')
  })

  it('keeps a link label and drops its address', () => {
    expect(plainMarkdown('See [the RFC](https://example.com/rfc) now')).toBe('See the RFC now')
  })

  it('drops task boxes and numbered list markers', () => {
    expect(plainMarkdown('1. First\n- [x] Done item')).toBe('First Done item')
  })
})

describe('notePreview', () => {
  it('is the first paragraph after the title heading, without Markdown', () => {
    const body = '# Rate limit design\n\nEvery public API gets a **per-tenant** bucket.\n\n## Goals'
    expect(notePreview(body)).toBe('Every public API gets a per-tenant bucket.')
  })

  it('joins the lines of a wrapped paragraph', () => {
    expect(notePreview('# Standup\n\nDeploy slipped\nto Monday.\n\nNext')).toBe(
      'Deploy slipped to Monday.'
    )
  })

  it('skips a fenced code block before the first paragraph', () => {
    expect(notePreview('# Title\n\n```ts\nconst a = 1\n```\n\nThe prose.')).toBe('The prose.')
  })

  it('is empty for a note with only a heading', () => {
    expect(notePreview('# Reading list')).toBe('')
  })
})
