import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXTENSION_BASE_CSS } from '../../src/extension-base-css'
import { readBeside } from '../../../test-support/src/files'

const TOKENS = readBeside(import.meta.url, '../../../../packages/extension-ui/src/tokens.css')
const CORE_DIRECTORY = fileURLToPath(new URL('../../../core-renderer/src', import.meta.url))
const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
// A raw size in `font-size`, or the size in the `font` shorthand (after any style and weight words).
const RAW_FONT_SIZE = /(?<![-\w])font(-size)?:\s*(?:(?:[a-z]+|\d{3})\s+)*[0-9.]+(px|rem)\b/g
const STYLE_ROOTS = [
  'packages/core-renderer/src',
  'packages/core-renderer-remote/src',
  'packages/extension-ui/src',
  'extensions',
]

/** Every stylesheet of the core renderer, as one text. */
const CORE_STYLES = readdirSync(CORE_DIRECTORY, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.css'))
  .map((file) => readFileSync(join(CORE_DIRECTORY, file), 'utf8'))
  .join('\n')

function definedTokens(css: string): Set<string> {
  return new Set([...css.matchAll(/^\s*(--tm-[a-z0-9-]+):/gm)].map((match) => match[1]))
}

describe('tokens.css', () => {
  it('is the text every extension document is injected with', () => {
    expect(EXTENSION_BASE_CSS).toContain(TOKENS)
  })

  it('defines every token the core uses, so no core rule resolves to nothing', () => {
    const defined = definedTokens(TOKENS)
    const referenced = [...CORE_STYLES.matchAll(/var\((--tm-[a-z0-9-]+)[,)]/g)].map((m) => m[1])
    expect(referenced.length).toBeGreaterThan(400)
    expect([...new Set(referenced.filter((name) => !defined.has(name)))]).toEqual([])
  })

  it('leaves the core without a second name for a token', () => {
    const secondNames = CORE_STYLES.split('\n').filter((line) =>
      /^\s*--(bg|text|border|accent|on-accent|danger|success|warning|space|radius|font)[a-z0-9-]*:/.test(
        line
      )
    )
    expect(secondNames).toEqual([])
  })

  it('replaces the dark values with light ones for the surfaces and text', () => {
    const light = TOKENS.slice(TOKENS.indexOf("[data-theme='light'] {"))
    for (const name of ['--tm-bg-base', '--tm-text-primary', '--tm-border', '--tm-accent-text']) {
      expect(light).toContain(`${name}:`)
    }
  })
})

/** Every stylesheet of the core and every extension, as repository paths. */
function allStylesheets(): string[] {
  return STYLE_ROOTS.flatMap((root) =>
    readdirSync(join(REPO_ROOT, root), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.css') && !/(^|\/)(node_modules|dist|coverage)\//.test(file))
      .map((file) => join(root, file))
  )
}

/** Each match of the pattern in any stylesheet, as `path: match`. */
function matchesInStylesheets(pattern: RegExp): string[] {
  return allStylesheets().flatMap((file) =>
    [...readFileSync(join(REPO_ROOT, file), 'utf8').matchAll(pattern)].map(
      (match) => `${file}: ${match[0]}`
    )
  )
}

describe('the type scale', () => {
  it('sizes every font from the type scale, in the core and every extension', () => {
    expect(allStylesheets().length).toBeGreaterThan(90)
    expect(matchesInStylesheets(RAW_FONT_SIZE)).toEqual([])
  })

  it('weighs every font from the weight tokens, in the core and every extension', () => {
    const rawFontWeight =
      /(?<![-\w])font-weight:(?!\s*(?:var\(--tm-font-weight-|inherit\b|normal\b))[^;}]+/g
    const shorthandWeight = /(?<![-\w])font:\s*(?:[a-z-]+\s+)*(?:\d{3}|bold)\b[^;}]*/g
    expect(matchesInStylesheets(rawFontWeight)).toEqual([])
    expect(matchesInStylesheets(shorthandWeight)).toEqual([])
  })

  it('writes headings and labels in sentence case, never forced to capitals', () => {
    expect(matchesInStylesheets(/text-transform:\s*uppercase/gi)).toEqual([])
  })
})

/** Names, counts, ages and meters: chrome a user reads, never copies, so it stays in the UI face. */
const UI_FACE_CHROME: Record<string, string[]> = {
  'sidebar/BranchRow.css': ['.branch-row__name', '.branch-row__rename', '.branch-row__age'],
  'sidebar/RepoHeader.css': ['.repo-header__count'],
  'sidebar/UnifiedSidebar.css': ['.unified-sidebar__scratch-count'],
  'sidebar/AppBand.css': ['.app-band__count'],
  'StatusBar.css': ['.app-status-bar'],
  'sidebar/TerminalRow.css': ['.terminal-row__bell'],
  'sidebar/InboxSidebar.css': [
    '.inbox-card__line',
    '.inbox__workspaces-head .inbox__settled-toggle span',
    '.inbox__workspace-count',
  ],
  'home/Tasks.css': ['.task-lane'],
  'home/StartWork.css': ['.start-work__branch-input', '.workspace-picker__branch'],
  'home/FirstRun.css': ['.first-run__number'],
  'overview/WallTile.css': ['.wall-tile__where', '.wall-tile__age', '.wall-tile__metrics'],
}

/** Each listed selector whose own rule sets the mono face, as `file: selector`. */
function chromeInTheMonoFace(): string[] {
  return Object.entries(UI_FACE_CHROME).flatMap(([file, selectors]) => {
    const css = readFileSync(join(CORE_DIRECTORY, 'components', file), 'utf8')
    const monoRules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, , body]) =>
      body.includes('var(--tm-font-mono)')
    )
    const monoSelectors = monoRules.flatMap(([, selectorList]) =>
      selectorList
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split(',')
        .map((selector) => selector.trim())
    )
    return selectors
      .filter((selector) => monoSelectors.includes(selector))
      .map((selector) => `${file}: ${selector}`)
  })
}

describe('the mono face', () => {
  it('leaves names, counts, ages and meters in the UI face', () => {
    expect(chromeInTheMonoFace()).toEqual([])
  })
})
