import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Guards the design system against contrast regressions: the dark `--tm-text-secondary`
// token previously sat at 4.20:1 (below WCAG AA) and was dimmer than `--tm-text-muted`
// (an inverted hierarchy). This test reads the real token values from styles.css and
// asserts every text token clears AA for normal text on its theme background, and
// that the primary > secondary > muted prominence order holds.
const CSS = readFileSync(
  fileURLToPath(new URL('../../../../extension-ui/src/tokens.css', import.meta.url)),
  'utf8'
)

function relativeLuminance(hex: string): number {
  const c = hex.replace('#', '')
  const channel = (i: number) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Extract a hex token value from a specific CSS block. */
function token(block: string, name: string): string {
  const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))
  if (!m) throw new Error(`token ${name} not found`)
  return m[1]
}

const rootBlock = CSS.slice(CSS.indexOf(':root'), CSS.indexOf("[data-theme='light']"))
const lightBlock = CSS.slice(CSS.indexOf("[data-theme='light']"))

const AA_NORMAL = 4.5

/** A token's colour in a theme: the light block falls back to :root for what it does not
 *  replace, and an alias such as var(--tm-text-primary) resolves in the same theme. */
function resolved(block: string, name: string): string {
  const own = block.match(new RegExp(`${name}:\\s*([^;]+);`))
  const value = (own ?? rootBlock.match(new RegExp(`${name}:\\s*([^;]+);`)))?.[1].trim()
  if (!value) throw new Error(`token ${name} not found`)
  const alias = value.match(/^var\((--tm-[a-z0-9-]+)\)$/)
  return alias ? resolved(block, alias[1]) : value
}

describe('design token contrast (WCAG AA)', () => {
  for (const [themeName, block] of [
    ['dark', rootBlock],
    ['light', lightBlock],
  ] as const) {
    const bg = token(block, '--tm-bg-base')
    const primary = token(block, '--tm-text-primary')

    it(`${themeName}: prominence order is primary > secondary > muted`, () => {
      const secondary = token(block, '--tm-text-secondary')
      const muted = token(block, '--tm-text-muted')
      const cPrimary = contrast(primary, bg)
      const cSecondary = contrast(secondary, bg)
      const cMuted = contrast(muted, bg)
      expect(cPrimary).toBeGreaterThan(cSecondary)
      expect(cSecondary).toBeGreaterThan(cMuted)
    })
  }
})

describe.each([
  ['dark', rootBlock],
  ['light', lightBlock],
])('%s: text on the fill it sits on reads at AA', (_theme, block) => {
  it.each([
    ['--tm-on-accent', '--tm-accent'],
    ['--tm-on-accent', '--tm-accent-hover'],
    ['--tm-on-ask', '--tm-ask'],
    ['--tm-on-ink', '--tm-ink'],
    ['--tm-ask-text', '--tm-bg-base'],
    ['--tm-ask-text', '--tm-bg-surface'],
    ['--tm-ask-text', '--tm-bg-card-hover'],
    ['--tm-ask-text', '--tm-bg-card'],
  ])('%s on %s', (text, fill) => {
    expect(contrast(resolved(block, text), resolved(block, fill))).toBeGreaterThanOrEqual(AA_NORMAL)
  })
})

/** An rgba() wash painted over an opaque hex, as the browser composites it. */
function washed(wash: string, under: string): string {
  const m = wash.match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/)
  if (!m) throw new Error(`not an rgba wash: ${wash}`)
  const alpha = Number(m[4])
  const base = under.replace('#', '')
  return `#${[1, 2, 3]
    .map((i) => {
      const below = parseInt(base.slice((i - 1) * 2, i * 2), 16)
      const mixed = Math.round(Number(m[i]) * alpha + below * (1 - alpha))
      return mixed.toString(16).padStart(2, '0')
    })
    .join('')}`
}

// The open ask card paints --tm-ask-dim over --tm-bg-card (ask-sheet.css), so its text is read there.
// Muted text stays off the card: on the wash it falls under AA in Night.
describe.each([
  ['dark', rootBlock],
  ['light', lightBlock],
])('%s: text on the open ask card reads at AA', (_theme, block) => {
  const card = washed(resolved(block, '--tm-ask-dim'), resolved(block, '--tm-bg-card'))
  it.each(['--tm-ask-text', '--tm-text-primary', '--tm-text-secondary'])('%s', (text) => {
    expect(contrast(resolved(block, text), card)).toBeGreaterThanOrEqual(AA_NORMAL)
  })
})

// The dark backgrounds once sat 1.04 to 1.16:1 apart, so no region stood apart from its neighbour.
// Each one now differs from the canvas (--tm-bg-base) by a step the eye separates. The steps
// are small because a hairline border also marks each region (ADR 174).
const canvas = token(rootBlock, '--tm-bg-base')
const againstCanvas = (name: string) => contrast(token(rootBlock, name), canvas)
const LADDER_STEP = 1.05
const lighterThanCanvas = (name: string) =>
  relativeLuminance(token(rootBlock, name)) > relativeLuminance(canvas)

describe('dark background ladder', () => {
  it('recesses the side panels below the canvas', () => {
    expect(lighterThanCanvas('--tm-bg-surface')).toBe(false)
    expect(againstCanvas('--tm-bg-surface')).toBeGreaterThanOrEqual(LADDER_STEP)
  })

  it('raises card, float and hover above the canvas in that order', () => {
    const raised = ['--tm-bg-card', '--tm-bg-elevated', '--tm-bg-card-hover']
    expect(raised.filter(lighterThanCanvas)).toEqual(raised)
    const [card, float, hover] = raised.map(againstCanvas)
    expect(card).toBeGreaterThanOrEqual(LADDER_STEP)
    expect(float).toBeGreaterThan(card)
    expect(hover).toBeGreaterThan(float)
  })
})

describe('dark text tiers', () => {
  it('keeps every text tier at AA on the lightest background it sits on', () => {
    const hover = token(rootBlock, '--tm-bg-card-hover')
    const tiers = ['--tm-text-primary', '--tm-text-secondary', '--tm-text-muted', '--tm-danger']
    const belowAa = tiers.filter((name) => contrast(token(rootBlock, name), hover) < AA_NORMAL)
    expect(belowAa).toEqual([])
  })

  it('keeps secondary and muted text far enough apart to read as two tiers', () => {
    const secondary = token(rootBlock, '--tm-text-secondary')
    expect(contrast(secondary, token(rootBlock, '--tm-text-muted'))).toBeGreaterThanOrEqual(1.5)
  })
})

/** A hex colour in OKLCH (Björn Ottosson's OKLab): lightness and chroma. */
function oklch(hex: string): { lightness: number; chroma: number } {
  const c = hex.replace('#', '')
  const linear = [0, 2, 4].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  })
  const [r, g, b] = linear
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const okA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const okB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return {
    lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    chroma: Math.hypot(okA, okB),
  }
}

// Night is read for eight hours and more, so no colour in it may glare (ADR 179).
// The ask color marks an Ask, and it alone may sit a little above the cap.
// The terminal's colours are the programs' own, so ADR 180 holds them to their own range.
const nightHexTokens = [...rootBlock.matchAll(/(--tm-[a-z0-9-]+):\s*(#[0-9a-fA-F]{6});/g)]
  .filter((match) => !match[1].startsWith('--tm-term-'))
  .map((match) => ({ name: match[1], chroma: oklch(match[2]).chroma }))
const ASK_TOKENS = ['--tm-ask', '--tm-ask-text']

describe('Night saturation (ADR 179)', () => {
  it('holds every colour token but the ask color to OKLCH chroma 0.10 or less', () => {
    const tooSaturated = nightHexTokens
      .filter(({ name, chroma }) => !ASK_TOKENS.includes(name) && chroma > 0.1)
      .map(({ name, chroma }) => `${name} ${chroma.toFixed(3)}`)
    expect(tooSaturated).toEqual([])
  })

  it('holds the ask color to OKLCH chroma 0.11 or less', () => {
    const tooSaturated = nightHexTokens
      .filter(({ name, chroma }) => ASK_TOKENS.includes(name) && chroma > 0.11)
      .map(({ name, chroma }) => `${name} ${chroma.toFixed(3)}`)
    expect(tooSaturated).toEqual([])
  })

  it('keeps primary text a soft grey, at OKLCH lightness 0.87 or less', () => {
    expect(oklch(token(rootBlock, '--tm-text-primary')).lightness).toBeLessThanOrEqual(0.87)
  })
})

const TERMINAL_HUES = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan']
const terminalHues = TERMINAL_HUES.flatMap((hue) => [`--tm-term-${hue}`, `--tm-term-bright-${hue}`])

describe('Terminal colours (ADR 180)', () => {
  it('gives every hued terminal colour OKLCH chroma 0.09 or more, so it never reads as white', () => {
    const tooGrey = terminalHues
      .map((name) => ({ name, chroma: oklch(token(rootBlock, name)).chroma }))
      .filter(({ chroma }) => chroma < 0.09)
      .map(({ name, chroma }) => `${name} ${chroma.toFixed(3)}`)
    expect(tooGrey).toEqual([])
  })

  it('keeps every hued terminal colour at AA on the terminal background', () => {
    const background = token(rootBlock, '--tm-term-bg')
    const belowAa = terminalHues.filter(
      (name) => contrast(token(rootBlock, name), background) < AA_NORMAL
    )
    expect(belowAa).toEqual([])
  })
})
