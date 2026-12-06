import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CircleCheck, CircleDashed, CircleX } from 'lucide-react'
import { StateTag } from '../src/StateTag'
import { inLight } from './in-light'

const meta = {
  title: 'Components/StateTag',
  component: StateTag,
  args: { state: 'blocking', label: 'Must fix' },
} satisfies Meta<typeof StateTag>

export default meta
type Story = StoryObj<typeof meta>

/** The tag's text is drawn in the state's token, so the word and the colour agree. */
async function expectStateColour(tag: HTMLElement, token: string): Promise<void> {
  const probe = document.createElement('span')
  probe.style.color = `var(${token})`
  tag.parentElement?.appendChild(probe)
  const expected = getComputedStyle(probe).color
  probe.remove()
  await expect(getComputedStyle(tag).color).toBe(expected)
}

export const Blocking: Story = {
  play: async ({ canvasElement }) => {
    const tag = within(canvasElement).getByText('Must fix')
    await expect(tag).toBeVisible()
    await expectStateColour(tag, '--tm-state-blocking')
  },
}
export const BlockingLight = inLight(Blocking)

export const Attention: Story = { args: { state: 'attention', label: 'Question' } }
export const AttentionLight = inLight(Attention)

export const Ready: Story = { args: { state: 'ready', label: 'Checks pass' } }
export const ReadyLight = inLight(Ready)

export const Neutral: Story = { args: { state: 'neutral', label: 'Nit' } }
export const NeutralLight = inLight(Neutral)

export const WithIcons: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: 8 }}>
      <StateTag state="blocking" label="2 failing" icon={CircleX} />
      <StateTag state="attention" label="1 pending" icon={CircleDashed} />
      <StateTag state="ready" label="8 passing" icon={CircleCheck} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expectStateColour(canvas.getByText('1 pending'), '--tm-state-attention')
    await expectStateColour(canvas.getByText('8 passing'), '--tm-state-ready')
  },
}
export const WithIconsLight = inLight(WithIcons)
