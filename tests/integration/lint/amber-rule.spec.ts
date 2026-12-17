import { describe, it, expect, afterEach } from 'vitest'
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, matchesGlob } from 'node:path'

/** The amber rule: amber (`--tm-ask*`) marks an Ask or a Handoff and nothing else, and its hex
 * lives only in tokens.css, so every other file names the token. */

const REPO = join(import.meta.dirname, '../../..')
const TOKENS = 'packages/extension-ui/src/tokens.css'

/** The ask and handoff parts that may paint amber. */
const ASK_PARTS = [
  TOKENS,
  'packages/extension-ui/src/{AskDock,AskSheet}.tsx',
  'packages/extension-ui/src/{ask-dock,ask-sheet}.css',
  'packages/core-renderer/src/shell/AskDockHost.{tsx,css}',
  'packages/core-renderer/src/components/home/{YourMove,AnswerInPlace,NeedsYou}.{tsx,css}',
  'packages/core-renderer/src/components/home/*Ask*.{tsx,css}',
  'packages/core-renderer/src/components/agent/{QuestionsBand,AgentView}.css',
  'packages/core-renderer/src/components/overview/WallTile.css',
  'packages/core-renderer/src/components/handoffs/**',
  'packages/core-renderer/src/components/NotificationPanel.css',
  'packages/core-renderer/src/components/sidebar/{AppBand,InboxSidebar}.css',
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
const AMBER_HEX = /#ffbf2f\b/i

const isAskPart = (file: string): boolean => ASK_PARTS.some((glob) => matchesGlob(file, glob))

/** Each source file under `root` that breaks the rule, with what it used. */
function amberViolations(root: string): string[] {
  const files = globSync(SOURCES, {
    cwd: root,
    exclude: (file) => NOT_SOURCE.some((glob) => matchesGlob(String(file), glob)),
  })
  return files.sort().flatMap((file) => {
    const text = readFileSync(join(root, file), 'utf8')
    const token = isAskPart(file) ? null : ASK_TOKEN.exec(text)
    const hex = file === TOKENS ? null : AMBER_HEX.exec(text)
    return [token, hex].flatMap((hit) => (hit ? [`${file}: ${hit[0]}`] : []))
  })
}

let fixture: string | null = null

/** A throwaway tree holding only `files`, each path relative to its root. */
function fixtureOf(files: Record<string, string>): string {
  fixture = mkdtempSync(join(tmpdir(), 'amber-rule-'))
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

describe('the amber rule', () => {
  it('holds across the repository', () => {
    expect(amberViolations(REPO)).toEqual([])
  })

  it('reports an ask token in a part that is not an ask', () => {
    const root = fixtureOf({
      'packages/core-renderer/src/components/overview/Wall.css':
        '.wall { color: var(--tm-ask-text); }',
    })
    expect(amberViolations(root)).toEqual([
      'packages/core-renderer/src/components/overview/Wall.css: --tm-ask-text',
    ])
  })

  it('reports the amber hex anywhere but tokens.css', () => {
    const root = fixtureOf({
      [TOKENS]: ':root { --tm-ask: #ffbf2f; }',
      'extensions/notepad/src/components/notepad.css': '.note { background: #FFBF2F; }',
    })
    expect(amberViolations(root)).toEqual([
      'extensions/notepad/src/components/notepad.css: #FFBF2F',
    ])
  })
})

describe('the amber rule leaves alone', () => {
  it('the ask token in an ask part and in a test', () => {
    const root = fixtureOf({
      'packages/extension-ui/src/ask-dock.css': '.dock { background: var(--tm-ask); }',
      'packages/core-renderer/tests/unit/contrast.spec.ts': "const ask = 'var(--tm-ask)'",
    })
    expect(amberViolations(root)).toEqual([])
  })

  it('the Storybook build, which bundles the ask parts into one sheet', () => {
    const root = fixtureOf({
      'packages/extension-ui/storybook-static/assets/iframe.css': ':root { --tm-ask: #ffbf2f; }',
    })
    expect(amberViolations(root)).toEqual([])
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

describe('the warning colour', () => {
  it('sits at least 15 degrees of hue away from amber, in Night and in Day', () => {
    const [nightAsk, dayAsk] = [valuesOf('--tm-ask')[0], valuesOf('--tm-ask-text')[1]]
    const distances = valuesOf('--tm-warning').map((warning, theme) =>
      Math.round(Math.abs(hueOf(warning) - hueOf(theme === 0 ? nightAsk : dayAsk)))
    )
    expect(distances.every((distance) => distance >= 15)).toBe(true)
  })
})
