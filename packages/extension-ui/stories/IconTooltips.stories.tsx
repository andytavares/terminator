import { useEffect } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Pin } from 'lucide-react'
import { installIconTooltips } from '../src/icon-tooltips'

// An icon with data-tooltip inside a titled button: hovering the icon names it ("Pinned"), not the
// button. The pointer behaviour needs a real hover delay, so its test is the unit spec
// (tests/unit/icon-tooltips.spec.tsx), which runs it on fake timers.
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

export const DataTooltipInsideButton: Story = {}
