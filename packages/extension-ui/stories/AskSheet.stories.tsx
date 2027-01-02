import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { AskSheet } from '../src/AskSheet'
import { inLight } from './in-light'

const NIGHT_ASK = 'rgb(115, 216, 240)'

const meta = {
  title: 'Components/AskSheet',
  component: AskSheet,
  args: {
    question: 'Do you want to create BoardScreen.tsx?',
    task: 'Rate limits across services',
    where: 'api-gateway / rate-limits',
    waiting: 'waiting 1 min',
    choices: [
      { number: 1, label: 'Yes' },
      { number: 2, label: 'Yes, and allow edits this session' },
      { number: 3, label: 'No' },
    ],
    onChoose: fn(),
    onReply: fn(),
    onTerminal: fn(),
    onSnooze: fn(),
    onSettle: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 760 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AskSheet>

export default meta
type Story = StoryObj<typeof meta>

const EXCERPT = (
  <pre>
    {[
      'Do you want to create BoardScreen.tsx?',
      '❯ 1. Yes',
      '  2. Yes, and allow edits this session',
      '  3. No',
    ].join('\n')}
  </pre>
)

// Pressing an answer sends its number, and a typed reply goes on Enter.
export const Default: Story = {
  args: { excerpt: EXCERPT },
  play: async ({ args, canvasElement }) => {
    const sheet = within(canvasElement).getByRole('region', {
      name: 'Do you want to create BoardScreen.tsx?',
    })
    await userEvent.click(
      within(sheet).getByRole('button', { name: '2 Yes, and allow edits this session' })
    )
    await expect(args.onChoose).toHaveBeenCalledWith(2)
    await userEvent.type(
      within(sheet).getByRole('textbox', { name: 'Reply in your own words' }),
      'Use a grid{Enter}'
    )
    await expect(args.onReply).toHaveBeenCalledWith('Use a grid')
    await userEvent.click(within(sheet).getByRole('button', { name: 'E Settle' }))
    await expect(args.onSettle).toHaveBeenCalled()
    // The ask color frames the sheet; it is not the fill.
    await expect(getComputedStyle(sheet).backgroundColor).not.toBe(NIGHT_ASK)
  },
}
export const DefaultLight = inLight(Default)

export const Guessed: Story = {
  args: { excerpt: EXCERPT, guessedBecause: 'Guessed: a numbered choice is on screen' },
}
export const GuessedLight = inLight(Guessed)

export const ExtensionAsk: Story = {
  args: {
    question: 'Review requested',
    detail: 'Add offline cache',
    where: 'web-console',
    choices: undefined,
    onReply: undefined,
    actions: [{ label: 'Start review', onPress: fn() }],
  },
}
export const ExtensionAskLight = inLight(ExtensionAsk)

// One line: the waiting age, the question and where; no answer buttons.
export const Compact: Story = {
  args: { compact: true, excerpt: EXCERPT, detail: 'Hidden in compact' },
  play: async ({ canvasElement }) => {
    const sheet = within(canvasElement).getByRole('region', {
      name: 'Do you want to create BoardScreen.tsx?',
    })
    await expect(within(sheet).queryAllByRole('button')).toHaveLength(0)
    await expect(
      within(sheet).getByText('Do you want to create BoardScreen.tsx?')
    ).toBeInTheDocument()
    await expect(within(sheet).queryByText('Hidden in compact')).toBeNull()
  },
}
export const CompactLight = inLight(Compact)
