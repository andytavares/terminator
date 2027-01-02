import { describe, it, expect, afterEach } from 'vitest'
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, matchesGlob } from 'node:path'

/** The ask color rule: `--tm-ask*` marks an Ask or a Handoff and nothing else, and its hex
 * lives only in tokens.css, so every other file names the token. */

const REPO = join(import.meta.dirname, '../../..')
const TOKENS = 'packages/extension-ui/src/tokens.css'

/** The ask and handoff parts that may use the ask color. */
const ASK_PARTS = [
  TOKENS,
  'packages/extension-ui/src/AskSheet.tsx',
  'packages/extension-ui/src/ask-sheet.css',
  'packages/core-renderer/src/components/home/{YourMove,AnswerInPlace,NeedsYou}.{tsx,css}',
  'packages/core-renderer/src/components/home/*Ask*.{tsx,css}',
  'packages/core-renderer/src/components/agent/{QuestionsBand,AgentView}.css',
  'packages/core-renderer/src/components/overview/WallTile.css',
  'packages/core-renderer/src/components/handoffs/**',
  'packages/core-renderer/src/components/NotificationPanel.css',
  'packages/core-renderer/src/components/sidebar/{AppBand,InboxSidebar,BranchRow,TerminalRow}.css',
  'packages/core-renderer/src/components/home/{Tasks,Insights}.css',
  'packages/core-renderer/src/styles.css',
  'packages/core-renderer-remote/src/mobile.css',
  'packages/core-renderer-remote/src/components/MobileAskSheet.tsx',
  'extensions/foundry/src/components/foundry.css',
]

const SOURCES = ['{packages,extensions}/**/*.{css,ts,tsx,html}']
const NOT_SOURCE = [
  '**/node_modules/**',
  '**/dist/**',
  '**/out/**',
  '**/storybook-static/**',
  '**/tests/**',
  '**/*.spec.*',
]
const ASK_TOKEN = /--tm-ask[\w-]*/
const ASK_HEX = /#(?:73d8f0|026789)\b/i

const isAskPart = (file: string): boolean => ASK_PARTS.some((glob) => matchesGlob(file, glob))

/** Each source file under `root` that breaks the rule, with what it used. */
function askColorViolations(root: string): string[] {
  const files = globSync(SOURCES, {
    cwd: root,
    exclude: (file) => NOT_SOURCE.some((glob) => matchesGlob(String(file), glob)),
  })
  return files.sort().flatMap((file) => {
    const text = readFileSync(join(root, file), 'utf8')
    const token = isAskPart(file) ? null : ASK_TOKEN.exec(text)
    const hex = file === TOKENS ? null : ASK_HEX.exec(text)
    return [token, hex].flatMap((hit) => (hit ? [`${file}: ${hit[0]}`] : []))
  })
}

let fixture: string | null = null

/** A throwaway tree holding only `files`, each path relative to its root. */
function fixtureOf(files: Record<string, string>): string {
  fixture = mkdtempSync(join(tmpdir(), 'ask-color-rule-'))
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(fixture, file)), { recursive: true })
    writeFileSync(join(fixture, file), text)
  }
  return fixture
}

afterEach(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true })
  fixture = null
})

describe('the ask color rule', () => {
  it('holds across the repository', () => {
    expect(askColorViolations(REPO)).toEqual([])
  })

  it('reports an ask token in a part that is not an ask', () => {
    const root = fixtureOf({
      'packages/core-renderer/src/components/overview/Wall.css':
        '.wall { color: var(--tm-ask-text); }',
    })
    expect(askColorViolations(root)).toEqual([
      'packages/core-renderer/src/components/overview/Wall.css: --tm-ask-text',
    ])
  })

  it('reports the ask hex anywhere but tokens.css', () => {
    const root = fixtureOf({
      [TOKENS]: ':root { --tm-ask: #026789; }',
      'extensions/notepad/src/components/notepad.css': '.note { background: #73D8F0; }',
    })
    expect(askColorViolations(root)).toEqual([
      'extensions/notepad/src/components/notepad.css: #73D8F0',
    ])
  })
})

describe('the ask color rule leaves alone', () => {
  it('the ask token in an ask part and in a test', () => {
    const root = fixtureOf({
      'packages/extension-ui/src/ask-sheet.css': '.sheet { background: var(--tm-ask); }',
      'packages/core-renderer/tests/unit/contrast.spec.ts': "const ask = 'var(--tm-ask)'",
    })
    expect(askColorViolations(root)).toEqual([])
  })

  it('the Storybook build, which bundles the ask parts into one sheet', () => {
    const root = fixtureOf({
      'packages/extension-ui/storybook-static/assets/iframe.css': ':root { --tm-ask: #026789; }',
    })
    expect(askColorViolations(root)).toEqual([])
  })
})

/** The hue of a `#rrggbb` colour, in degrees. */
function hueOf(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const span = max - Math.min(r, g, b)
  if (span === 0) return 0
  if (max === r) return (60 * ((g - b) / span) + 360) % 360
  if (max === g) return 60 * ((b - r) / span + 2)
  return 60 * ((r - g) / span + 4)
}

/** Every value `token` takes in tokens.css: Night's first, then Day's. */
function valuesOf(token: string): string[] {
  const text = readFileSync(join(REPO, TOKENS), 'utf8')
  return [...text.matchAll(new RegExp(`${token}:\\s*(#[0-9a-f]{6})`, 'gi'))].map((m) => m[1])
}

/** The distance between two hues around the color wheel, at most 180 degrees. */
function hueDistance(a: string, b: string): number {
  const distance = Math.abs(hueOf(a) - hueOf(b))
  return Math.min(distance, 360 - distance)
}

describe('the ask color', () => {
  it.each([
    ['Night', '--tm-warning', 0],
    ['Night', '--tm-danger', 0],
    ['Night', '--tm-accent', 0],
    ['Day', '--tm-warning', 1],
    ['Day', '--tm-danger', 1],
    ['Day', '--tm-accent', 1],
  ])('in %s sits at least 30 degrees of hue away from %s', (_name, other, theme) => {
    const distance = hueDistance(valuesOf('--tm-ask-text')[theme], valuesOf(other)[theme])
    expect(distance).toBeGreaterThanOrEqual(30)
  })
})

/** The declarations of the first rule for exactly `selector` in a core stylesheet. */
function declarationsOf(file: string, selector: string): string {
  const css = `\n${readFileSync(join(REPO, 'packages/core-renderer/src', file), 'utf8')}`
  const start = css.indexOf(`\n${selector} {`)
  if (start === -1) throw new Error(`${selector} not found in ${file}`)
  return css.slice(start, css.indexOf('}', start))
}

describe('a mark that says "Needs you"', () => {
  it.each([
    ['styles.css', ':root'],
    ['components/home/Tasks.css', '.state-glyph--needs-you'],
    ['components/home/Insights.css', '.ins__seg--you'],
    ['components/sidebar/BranchRow.css', '.branch-row__state .state-chip--awaiting-input'],
    ['components/sidebar/TerminalRow.css', '.terminal-row__state .state-chip--awaiting-input'],
  ])('takes the ask color, not the warning color: %s %s', (file, selector) => {
    const declarations = declarationsOf(file, selector)
    expect(declarations).toMatch(ASK_TOKEN)
    expect(declarations).not.toContain('--tm-warning')
  })
})

describe('the agent prompt', () => {
  it('is marked with the ask color, not filled with it', () => {
    const declarations = declarationsOf('components/agent/AgentView.css', '.agent-ask')
    expect(declarations).toContain('var(--tm-ask-dim)')
    expect(declarations).not.toMatch(/background(-color)?: var\(--tm-ask\)/)
  })
})
