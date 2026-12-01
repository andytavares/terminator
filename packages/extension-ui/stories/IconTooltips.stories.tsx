import { useEffect } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { Pin } from 'lucide-react'
import { installIconTooltips } from '../src/icon-tooltips'

function PinnedCard() {
  useEffect(() => installIconTooltips(document), [])
  return (
    <button type="button" title="Fix login bug" className="story-icon-tooltip">
      <style>{'.story-icon-tooltip svg { width: 16px; height: 16px; }'}</style>
      <Pin data-tooltip="Pinned" />
    </button>
  )
}

const meta = {
  title: 'Components/IconTooltips',
  component: PinnedCard,
} satisfies Meta<typeof PinnedCard>

export default meta
type Story = StoryObj<typeof meta>

/** Resolves when the tooltip popover opens: it opens after a hover delay, so the story waits on
 * the popover's own toggle event, not on a time. */
function tooltipOpened(): Promise<HTMLElement> {
  return new Promise((resolve) => {
    const onToggle = (event: Event): void => {
      const tip = event.target as HTMLElement
      if (!tip.classList.contains('tmui-tooltip') || tip.hidden) return
      document.removeEventListener('toggle', onToggle, true)
      resolve(tip)
    }
    document.addEventListener('toggle', onToggle, true)
  })
}

export const DataTooltipInsideButton: Story = {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button')
    const opened = tooltipOpened()
    await userEvent.hover(button.querySelector('svg')!)
    expect((await opened).textContent).toBe('Pinned')
  },
}
