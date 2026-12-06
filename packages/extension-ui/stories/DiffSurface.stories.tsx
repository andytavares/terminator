import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { DiffSurface, LaneNote } from '../src/DiffSurface'
import type { DiffSurfaceHunk, DiffSurfaceLine } from '../src/DiffSurface'
import { Button } from '../src/Button'
import { StateTag } from '../src/StateTag'
import { inLight } from './in-light'

const SWAPPED: DiffSurfaceLine = {
  type: 'add',
  content: '  return b - a',
  oldLineNumber: null,
  newLineNumber: 6,
  words: [
    { text: '  return ', changed: false },
    { text: 'b - a', changed: true },
  ],
}

const HUNKS: DiffSurfaceHunk[] = [
  {
    header: '@@ -1,4 +1,6 @@ export function add',
    lines: [
      {
        type: 'context',
        content: 'export function add(a: number, b: number) {',
        oldLineNumber: 1,
        newLineNumber: 1,
      },
      { type: 'context', content: '  return a + b', oldLineNumber: 2, newLineNumber: 2 },
      { type: 'context', content: '}', oldLineNumber: 3, newLineNumber: 3 },
      {
        type: 'remove',
        content: '  return a - b',
        oldLineNumber: 4,
        newLineNumber: null,
        words: [
          { text: '  return ', changed: false },
          { text: 'a - b', changed: true },
        ],
      },
      {
        type: 'add',
        content: 'export function subtract(a: number, b: number) {',
        oldLineNumber: null,
        newLineNumber: 5,
      },
      SWAPPED,
      { type: 'add', content: '}', oldLineNumber: null, newLineNumber: 7 },
    ],
  },
]

const meta = {
  title: 'Components/DiffSurface',
  component: DiffSurface,
  args: { hunks: HUNKS },
  decorators: [(Story) => <div style={{ width: 720 }}>{Story()}</div>],
} satisfies Meta<typeof DiffSurface>

export default meta
type Story = StoryObj<typeof meta>

/** The colour a token resolves to, read the way the browser paints it. */
function tokenColour(host: HTMLElement, token: string): string {
  const probe = document.createElement('span')
  probe.style.backgroundColor = `var(${token})`
  host.appendChild(probe)
  const colour = getComputedStyle(probe).backgroundColor
  probe.remove()
  return colour
}

function rowShowing(canvasElement: HTMLElement, text: string): HTMLElement {
  return within(canvasElement).getByText(text).closest('tr') as HTMLElement
}

export const Unified: Story = {
  play: async ({ canvasElement }) => {
    const row = rowShowing(canvasElement, 'b - a')
    await expect(getComputedStyle(row).height).toBe('20px')
    await expect(getComputedStyle(row).backgroundColor).toBe(
      tokenColour(canvasElement, '--tm-diff-added-bg')
    )
    const word = within(canvasElement).getByText('b - a')
    await expect(getComputedStyle(word).backgroundColor).toBe(
      tokenColour(canvasElement, '--tm-diff-added-word-bg')
    )
  },
}
export const UnifiedLight = inLight(Unified)

export const Split: Story = {
  args: { layout: 'split', sideLabels: ['main', 'feat/subtract'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('columnheader', { name: 'feat/subtract' })).toBeVisible()
    const row = rowShowing(canvasElement, 'a - b')
    await expect(
      within(row).getByText('export function subtract(a: number, b: number) {')
    ).toBeVisible()
  },
}
export const SplitLight = inLight(Split)

export const Compact: Story = {
  args: { density: 'compact' },
  play: async ({ canvasElement }) => {
    await expect(getComputedStyle(rowShowing(canvasElement, 'b - a')).height).toBe('18px')
  },
}

const agentNote = (line: DiffSurfaceLine) =>
  line === SWAPPED ? (
    <LaneNote
      lane="agent"
      header={
        <>
          <span>Agent · private to you</span>
          <StateTag state="blocking" label="Must fix" />
          <b>subtract swaps its operands</b>
        </>
      }
      actions={
        <>
          <Button variant="primary" size="sm">
            Post as my comment
          </Button>
          <Button variant="ghost" size="sm">
            Dismiss
          </Button>
        </>
      }
    >
      It returns b - a, so subtract(5, 3) gives -2.
    </LaneNote>
  ) : null

export const WithNotesAndEdges: Story = {
  args: {
    notesFor: agentNote,
    edgeFor: (line) => (line.newLineNumber === 5 || line === SWAPPED ? 'agent' : undefined),
  },
  play: async ({ canvasElement }) => {
    const note = within(canvasElement).getByRole('note')
    await expect(note).toBeVisible()
    await expect(getComputedStyle(note).borderTopStyle).toBe('dashed')
    await expect(note.closest('tr')?.previousElementSibling).toBe(
      rowShowing(canvasElement, 'b - a')
    )
    const edge = rowShowing(canvasElement, 'b - a').firstElementChild as HTMLElement
    await expect(getComputedStyle(edge).backgroundColor).toBe(
      tokenColour(canvasElement, '--tm-lane-agent')
    )
  },
}
export const WithNotesAndEdgesLight = inLight(WithNotesAndEdges)
