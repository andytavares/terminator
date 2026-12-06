import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const CSS = readFileSync(
  fileURLToPath(new URL('../../../src/components/terminal/TabBar.css', import.meta.url)),
  'utf8'
)

describe('TabBar.css — agent colour', () => {
  it('takes the agent colour from the --tm-agent token, not a private violet', () => {
    expect(CSS).not.toContain('rgba(139')
    expect(CSS).not.toContain('--agent-clr')
    expect(CSS).toContain('var(--tm-agent)')
  })
})
