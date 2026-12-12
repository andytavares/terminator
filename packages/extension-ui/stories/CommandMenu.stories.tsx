import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { CommandMenu } from '../src/CommandMenu'
import { inLight } from './in-light'

const meta = {
  title: 'Components/CommandMenu',
  component: CommandMenu,
  args: {
    id: 'composer-commands',
    label: 'Skills and commands',
    options: [
      { id: 'cmd-research', name: 'at:research', description: 'Turn a brief into a One Pager' },
      { id: 'cmd-review', name: 'at:review', description: 'Review the branch diff' },
    ],
    match: 'at:re',
    highlight: 0,
    onPick: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ position: 'relative', height: 200 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CommandMenu>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const options = within(canvasElement).getAllByRole('option')
    await expect(options[0]).toHaveAttribute('aria-selected', 'true')
    await userEvent.pointer({ keys: '[MouseLeft>]', target: options[1] })
    await expect(args.onPick).toHaveBeenCalledWith(1)
  },
}

export const SecondHighlighted: Story = {
  args: { highlight: 1 },
  play: async ({ canvasElement }) => {
    const options = within(canvasElement).getAllByRole('option')
    await expect(options[1]).toHaveAttribute('aria-selected', 'true')
    await expect(options[0]).toHaveAttribute('aria-selected', 'false')
  },
}

export const Line: Story = {
  args: {
    layout: 'line',
    match: '',
    options: [
      {
        id: 'cmd-research',
        name: 'at:research',
        description: 'Turn a brief into a design document',
        hint: 'brief or path',
      },
      { id: 'cmd-compact', name: 'compact', description: 'Clear history but keep a summary' },
    ],
  },
  decorators: [(Story) => <div style={{ width: 720 }}>{Story()}</div>],
}

export const DefaultLight = inLight(Default)
export const SecondHighlightedLight = inLight(SecondHighlighted)
export const LineLight = inLight(Line)
