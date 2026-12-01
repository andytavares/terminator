import { useEffect } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { Pin } from 'lucide-react'
import { installIconTooltips } from '../src/icon-tooltips'

function PinnedCard() {
  useEffect(() => installIconTooltips(document), [])
  return (
    <button type="button" title="Fix login bug">
      <Pin size={16} data-tooltip="Pinned" />
    </button>
  )
}

const meta = {
  title: 'Components/IconTooltips',
  component: PinnedCard,
} satisfies Meta<typeof PinnedCard>

export default meta
type Story = StoryObj<typeof meta>

export const DataTooltipInsideButton: Story = {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button')
    await userEvent.hover(button.querySelector('svg')!)
    await waitFor(() => expect(document.querySelector('.tmui-tooltip')?.textContent).toBe('Pinned'))
  },
}
