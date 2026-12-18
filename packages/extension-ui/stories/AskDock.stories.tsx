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
    (Story, { parameters }) => (
      <div style={{ width: parameters.dockWidth ?? 880 }}>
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

const LONG_ANSWERS = [
  {
    number: 1,
    label:
      'Yes, create BoardScreen.tsx and wire it into the router with the new layout, then update every story that renders the old screen',
  },
  {
    number: 2,
    label:
      'No, keep the launcher as it is and leave this pull request without the board screen until the design review is finished',
    description: 'Nothing is written; the agent carries on without the file.',
  },
  {
    number: 3,
    label:
      'Ask me again after the next commit, once the tests that cover the board screen have been written and are passing',
  },
]
const NINE_ANSWERS = Array.from({ length: 9 }, (_, index) => ({
  number: index + 1,
  label: `Choice ${index + 1}`,
}))

// Every part of the bar stays inside its box and the question keeps some width, at any width.
async function expectDockHolds(canvasElement: HTMLElement, answerCount: number): Promise<void> {
  const canvas = within(canvasElement)
  const dock = canvas.getByRole('region', { name: QUESTION })
  const buttons = canvas.getAllByRole('button')
  await expect(buttons).toHaveLength(answerCount + 2)
  for (const button of buttons) await expectInside(button, dock)
  const question = canvas.getByText(QUESTION)
  await expectInside(question, dock)
  await expect(question.getBoundingClientRect().width).toBeGreaterThan(0)
}

const longAnswersPlay: Story['play'] = async ({ canvasElement }) => {
  await expectDockHolds(canvasElement, LONG_ANSWERS.length)
  const canvas = within(canvasElement)
  await expect(canvas.getByRole('button', { name: new RegExp(LONG_ANSWERS[0].label) })).toHaveAttribute(
    'title',
    LONG_ANSWERS[0].label,
  )
  await expect(canvas.getByTitle(/^No, keep the launcher/)).toHaveAttribute(
    'title',
    `${LONG_ANSWERS[1].label} — ${LONG_ANSWERS[1].description}`,
  )
}

export const LongAnswersNarrow: Story = {
  args: { answers: LONG_ANSWERS },
  parameters: { dockWidth: 480 },
  play: longAnswersPlay,
}
export const LongAnswersNarrowLight = inLight(LongAnswersNarrow)

export const LongAnswersWide: Story = {
  args: { answers: LONG_ANSWERS },
  parameters: { dockWidth: 1064 },
  play: longAnswersPlay,
}
export const LongAnswersWideLight = inLight(LongAnswersWide)

export const NineAnswersNarrow: Story = {
  args: { answers: NINE_ANSWERS, moreCount: 2 },
  parameters: { dockWidth: 480 },
  play: async ({ canvasElement }) => expectDockHolds(canvasElement, NINE_ANSWERS.length),
}
export const NineAnswersNarrowLight = inLight(NineAnswersNarrow)

export const NineAnswersWide: Story = {
  args: { answers: NINE_ANSWERS, moreCount: 2 },
  parameters: { dockWidth: 1064 },
  play: async ({ canvasElement }) => expectDockHolds(canvasElement, NINE_ANSWERS.length),
}
export const NineAnswersWideLight = inLight(NineAnswersWide)
