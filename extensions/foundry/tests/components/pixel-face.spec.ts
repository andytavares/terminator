import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

// VT323 is the factory floor's pixel face. Anywhere else in Foundry the UI face reads.
const SOURCE = fileURLToPath(new URL('../../src', import.meta.url))
const FACTORY = join(SOURCE, 'components', 'factory')

function stylesheets(): string[] {
  return readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.css'))
    .map((file) => join(SOURCE, file))
}

describe('the pixel face', () => {
  it('appears in no Foundry stylesheet outside the factory components', () => {
    const outside = stylesheets()
      .filter((file) => !file.startsWith(FACTORY))
      .filter((file) => readFileSync(file, 'utf8').includes('VT323'))
      .map((file) => relative(SOURCE, file))
    expect(outside).toEqual([])
  })

  it('is still drawn on the factory floor', () => {
    const factory = stylesheets().filter((file) => file.startsWith(FACTORY))
    expect(
      factory.some((file) => readFileSync(file, 'utf8').includes("font-family: 'VT323'"))
    ).toBe(true)
  })
})
