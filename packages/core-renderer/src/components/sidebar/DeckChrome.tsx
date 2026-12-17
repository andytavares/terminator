import type React from 'react'
import { PanelLeft } from 'lucide-react'
import { IconButton } from '@terminator/extension-ui'
import './Deck.css'

/** The deck's first row: the button that hides it, as ⌘B does. */
export function DeckHead({ onHide }: { onHide: () => void }): React.JSX.Element {
  return (
    <div className="deck-head">
      <IconButton size="sm" icon={PanelLeft} label="Hide deck (⌘B)" onClick={onHide} />
    </div>
  )
}
