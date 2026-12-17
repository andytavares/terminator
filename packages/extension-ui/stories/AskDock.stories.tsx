import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { AskDock } from '../src/AskDock'
import { expectInside } from './geometry'
import { inLight } from './in-light'

const QUESTION = 'Create BoardScreen.tsx?'
// The amber of the glyph, and the solid fill the dock no longer paints.
const NIGHT_ASK_TEXT = 'rgb(225, 182, 108)'
const DAY_ASK_TEXT = 'rgb(133, 86, 0)'
const NIGHT_AMBER = 'rgb(225, 182, 108)'
const DAY_AMBER = 'rgb(255, 191, 47)'

const meta = {
  title: 'Components/AskDock',
  component: AskDock,
  args: {
    question: QUESTION,
    from: 'Rate limits across services · api-gateway/rate-limits',
    answers: [
      { number: 1, label: 'Yes' },
      { number: 2, label: 'Yes, allow edits' },
      { number: 3, label: 'No' },
    ],
    onAnswer: fn(),
    onOpen: fn(),
    onSnooze: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 880 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AskDock>

export default meta
type Story = StoryObj<typeof meta>

// With the dock focused, a number key answers that choice.
export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const dock = within(canvasElement).getByRole('region', { name: QUESTION })
    dock.focus()
    await expect(dock).toHaveFocus()
    await userEvent.keyboard('2')
    await expect(args.onAnswer).toHaveBeenCalledWith(2)
    await expect(getComputedStyle(dock).backgroundColor).not.toBe(NIGHT_AMBER)
    await expect(getComputedStyle(glyphOf(dock)).color).toBe(NIGHT_ASK_TEXT)
  },
}

const glyphOf = (dock: HTMLElement): Element => dock.querySelector('.tmui-ask-dock__glyph')!

// The Day theme marks the ask with its own darker amber.
export const DefaultLight: Story = {
  ...inLight(Default),
  play: async ({ canvasElement }) => {
    const dock = within(canvasElement).getByRole('region', { name: QUESTION })
    await expect(getComputedStyle(dock).backgroundColor).not.toBe(DAY_AMBER)
    await expect(getComputedStyle(glyphOf(dock)).color).toBe(DAY_ASK_TEXT)
  },
}

export const MoreAsks: Story = {
  args: { moreCount: 3 },
  // The count stays inside the bar: a long question gives way first.
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expectInside(canvas.getByText('+3 more'), canvas.getByRole('region', { name: QUESTION }))
  },
}
export const MoreAsksLight = inLight(MoreAsks)

export const NoAnswerKeys: Story = { args: { answers: [], question: 'Waiting on your reply' } }
export const NoAnswerKeysLight = inLight(NoAnswerKeys)
