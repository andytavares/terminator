import { test, expect, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  AppHandle,
  addAndSelectProject,
  closeApp,
  createWorkspace,
  launchApp,
  inkIn,
  readTerminalRowsIn,
} from './helpers'
import { expectTerminalFocused } from './session-views'

// A branch's terminal draws up to its right edge and no further (docs/ARCHITECTURE.md, "Renderer
// choice"). Layout and glyph ink exist only in a real window, so this stays end to end.

let handle: AppHandle

test.beforeAll(async () => {
  handle = await launchApp()
  await createWorkspace(handle.page, 'Edge', mkdtempSync(join(tmpdir(), 'terminator-e2e-edge-')))
  await addAndSelectProject(handle.page, 'Edge', 'edge-branch')
  await expect(handle.page.locator('.terminal-pane').first()).toBeVisible()
})

test.afterAll(async () => closeApp(handle))

// ── The terminal's right edge ─────────────────────────────────────────────────
// Positions alone cannot see a clipped glyph, hence the ink and overflow checks.

// xterm's default scrollbar width (ITerminalOptions.overviewRuler.width falls back to 14);
// FitAddon subtracts the same value from the columns it proposes.
const SCROLLBAR_WIDTH_PX = 14
// The single pane's terminal, the one the ruler is typed into before the split.
const PANE_SCREEN = '.terminal-pane__container .xterm-screen'

interface Geometry {
  scrollbarPx: number
  screenRight: number
  viewportContentRight: number
  renderedRight: number
}

// WebGL draws into canvases and has no `.xterm-rows`; the DOM renderer has rows and no canvas.
function scrollbarGeometry(selector: string): Promise<Geometry> {
  return handle.page.evaluate((sel) => {
    const scope = document.querySelector(sel) as HTMLElement
    const bar = scope.querySelector(
      '.xterm-scrollable-element > .scrollbar.vertical'
    ) as HTMLElement
    const sc = scope.querySelector('.xterm-screen') as HTMLElement
    const drawn = scope.querySelectorAll('.xterm-rows div, .xterm-screen canvas')
    let renderedRight = 0
    drawn.forEach((d) => {
      const b = (d as HTMLElement).getBoundingClientRect()
      if (b.width > 0 && b.right > renderedRight) renderedRight = b.right
    })
    return {
      scrollbarPx: bar.offsetWidth,
      screenRight: sc.getBoundingClientRect().right,
      viewportContentRight: bar.getBoundingClientRect().left,
      renderedRight,
    }
  }, selector)
}

/** The pane's scrollbar takes its exact layout width, and nothing drawn reaches under it. A
 * zero-width scrollbar means OS overlay scrollbars, which let glyphs render underneath. */
async function expectTextClearOfScrollbar(container: string): Promise<void> {
  await expect
    .poll(async () => {
      const g = await scrollbarGeometry(container)
      return {
        scrollbarPx: g.scrollbarPx,
        screenClear: g.screenRight <= g.viewportContentRight,
        renderedClear: g.renderedRight <= g.viewportContentRight,
      }
    })
    .toEqual({ scrollbarPx: SCROLLBAR_WIDTH_PX, screenClear: true, renderedClear: true })
}

// The canvas's rightmost 4px, inside the last cell, must be blank before the ruler and inked
// after, or the last column was clipped or never drawn. A screenshot is the only read-back:
// WebGL clears its buffer after compositing.
const STRIP_WIDTH_PX = 4

async function lastColumnInk(): Promise<number> {
  const { page } = handle
  // The add-on's text canvas; its link layer is a second canvas of the same size.
  const canvas = page.locator(`${PANE_SCREEN} canvas:not(.xterm-link-layer)`)
  const box = (await canvas.boundingBox())!
  const right = box.x + box.width
  const png = await page.screenshot({
    clip: { x: right - STRIP_WIDTH_PX, y: box.y, width: STRIP_WIDTH_PX, height: box.height },
  })
  return inkIn(page, png)
}

// Exactly `tput cols` '#'s, so the advance drift accumulates across the full width; awk is on
// every runner. No trailing newline, so the row holds nothing but the ruler.
const RULER_COMMAND =
  'clear; C=$(tput cols); awk -v c=$C \'BEGIN{s="";for(i=0;i<c;i++)s=s"#";printf "%s",s}\'\n'

/** The index of the ruler row on the screen, or -1 while the ruler has not been printed. Found by
 * content, not at row 0: on CI the shell may print a notice first. */
async function rulerRowIndex(): Promise<number> {
  const rows = await readTerminalRowsIn(handle.page.locator(PANE_SCREEN))
  return rows.findIndex((row) => /^#+$/.test(row) && row.length >= 40)
}

/** WebGL draws to a canvas, so the ruler's last column is read as ink in the pixels. */
async function expectRulerInkInLastColumn(page: Page): Promise<void> {
  await page.keyboard.type('clear\n')
  await expect.poll(lastColumnInk).toBe(0)
  await page.keyboard.type(RULER_COMMAND)
  // The typed command is longer than a row and inks the last column too, so wait for the ruler.
  await expect.poll(rulerRowIndex).toBeGreaterThanOrEqual(0)
  await expect
    .poll(lastColumnInk, {
      message: 'the last column of the full-width ruler line was not drawn',
    })
    .toBeGreaterThan(0)
}

/** The ruler row's columns, and its content width against its clip box. */
async function measureRulerRow(
  page: Page
): Promise<{ cols: number; scrollW: number; clientW: number }> {
  const screen = page.locator(PANE_SCREEN)
  await expect.poll(rulerRowIndex).toBeGreaterThanOrEqual(0)
  // The DOM renderer draws the screen's rows in order, one div each; its clip box is the
  // thing under test, so this measures the DOM on purpose.
  return screen.evaluate(
    (element, index) => {
      const el = element.querySelector('.xterm-rows')!.children[index] as HTMLElement
      const text = (el.textContent ?? '').replace(/\u00a0/g, ' ').trimEnd()
      return { cols: text.length, scrollW: el.scrollWidth, clientW: el.clientWidth }
    },
    await rulerRowIndex()
  )
}

// Must run on a FULL-WIDTH single pane, hence before the split: the overhang is cols x
// per-column drift, so a half-width pane roughly halves it and can round away to nothing.
async function lastColumnGlyphNotClipped(): Promise<void> {
  const { page } = handle
  await page.locator(PANE_SCREEN).click()
  await expectTerminalFocused(page)
  if ((await page.locator(`${PANE_SCREEN} canvas`).count()) > 0) {
    await expectRulerInkInLastColumn(page)
    return
  }
  await page.keyboard.type(RULER_COMMAND)
  const m = await measureRulerRow(page)
  // Guard the guard: too few columns and the accumulated overhang rounds to zero.
  expect(m.cols, 'ruler row too narrow for the overhang to be measurable').toBeGreaterThanOrEqual(
    80
  )
  expect(
    m.scrollW,
    `row content (${m.scrollW}px) overflows its clip box (${m.clientW}px) — the last column's glyph is being sliced`
  ).toBeLessThanOrEqual(m.clientW)
}

async function splitPaneTextClearOfScrollbar(): Promise<void> {
  await handle.page.keyboard.press('Meta+d')
  await expect(handle.page.locator('.leaf-pane').first()).toBeVisible()
  await expectTextClearOfScrollbar('.leaf-pane__container')
}

async function paddingIsTheTerminalsColour(): Promise<void> {
  const colours = () =>
    handle.page.evaluate(() => {
      const xterm = document.querySelector('.xterm')!
      return {
        surround: getComputedStyle(xterm.parentElement!).backgroundColor,
        padding: getComputedStyle(xterm.querySelector('.xterm-viewport')!).backgroundColor,
      }
    })
  // --tm-term-bg behind a clear viewport: the padding shows the cells' colour.
  await expect.poll(colours).toEqual({ surround: 'rgb(11, 13, 20)', padding: 'rgba(0, 0, 0, 0)' })
}

/** A flow's steps in order, each titled for the behaviour it checks. */
type Steps = Array<[title: string, body: () => Promise<void>]>

// The terminal draws in the narrow mono face (ADR 179): a cell is 0.60 of the 13px font size.
// The wide face's default width would make it 0.70, so this fails if the narrow face is lost.
const TERMINAL_FONT_PX = 13
const NARROW_ADVANCE_EM = 0.6

/** One cell's width, from the full-width ruler: the screen's width over its columns. */
async function cellIsNarrow(page: Page): Promise<void> {
  await page.locator(PANE_SCREEN).click()
  await page.keyboard.type(RULER_COMMAND)
  await expect.poll(rulerRowIndex).toBeGreaterThanOrEqual(0)
  const rows = await readTerminalRowsIn(page.locator(PANE_SCREEN))
  const cols = rows[await rulerRowIndex()].length
  const screenWidth = await page.locator(PANE_SCREEN).evaluate((el) => el.clientWidth)
  expect(screenWidth / cols / TERMINAL_FONT_PX).toBeCloseTo(NARROW_ADVANCE_EM, 1)
}

const RIGHT_EDGE_STEPS: Steps = [
  ['single pane: a cell is the narrow mono width', () => cellIsNarrow(handle.page)],
  [
    'single pane: the scrollbar has its real width and no text runs under it',
    () => expectTextClearOfScrollbar('.terminal-pane__container'),
  ],
  ['the last-column glyph is not clipped', lastColumnGlyphNotClipped],
  ['split pane: no text runs under the scrollbar', splitPaneTextClearOfScrollbar],
  [
    "the padding around the terminal is the terminal's own colour, so no edge shows",
    paddingIsTheTerminalsColour,
  ],
]

test("a branch's terminal draws up to its right edge and no further", async () => {
  for (const [title, body] of RIGHT_EDGE_STEPS) await test.step(title, body)
})
