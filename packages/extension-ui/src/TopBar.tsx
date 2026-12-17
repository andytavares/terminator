import React from 'react'
import { ArrowLeft, ArrowRight, Search } from 'lucide-react'
import { IconButton } from './IconButton'
import { Kbd } from './Kbd'
import './top-bar.css'

export interface TopBarProps {
  /** The place shown: "Home", "Wall", a task's name. */
  title: React.ReactNode
  onBack: () => void
  onForward: () => void
  canGoBack?: boolean
  canGoForward?: boolean
  /** Opens the command menu; the field is a button, the menu does the typing. */
  onOpenCommand: () => void
  commandPlaceholder?: string
  commandShortcut?: string
  /** Before the arrows: a control the page needs there, such as showing a hidden deck. */
  leading?: React.ReactNode
  /** The place's own tabs, after its title: "Today", "Insights", "Scheduled". */
  tabs?: React.ReactNode
  /** The page's actions on the right: "New chat", "Start work". */
  actions?: React.ReactNode
}

/** The bar over a page: back and forward, the place's title and tabs, the command field in the
 * centre, and the page's actions on the right. */
export function TopBar({ actions, ...props }: TopBarProps): React.JSX.Element {
  return (
    <header className="tmui-top-bar">
      <TopBarStart {...props} />
      <CommandField {...props} />
      <div className="tmui-top-bar__actions">{actions}</div>
    </header>
  )
}

function TopBarStart({
  title,
  onBack,
  onForward,
  canGoBack = true,
  canGoForward = true,
  leading,
  tabs,
}: Omit<TopBarProps, 'actions'>): React.JSX.Element {
  return (
    <div className="tmui-top-bar__start">
      {leading}
      <IconButton size="sm" icon={ArrowLeft} label="Back" onClick={onBack} disabled={!canGoBack} />
      <IconButton
        size="sm"
        icon={ArrowRight}
        label="Forward"
        onClick={onForward}
        disabled={!canGoForward}
      />
      {/* Not a heading: the page under the bar has its own, and two would name one place twice. */}
      <span className="tmui-top-bar__title">{title}</span>
      <div className="tmui-top-bar__tabs">{tabs}</div>
    </div>
  )
}

function CommandField({
  onOpenCommand,
  commandPlaceholder = 'Search tasks, start work, or ask an agent',
  commandShortcut = '⌘P',
}: Pick<TopBarProps, 'onOpenCommand' | 'commandPlaceholder' | 'commandShortcut'>) {
  return (
    <button type="button" className="tmui-top-bar__command" onClick={onOpenCommand}>
      <Search aria-hidden="true" />
      <span className="tmui-top-bar__placeholder">{commandPlaceholder}</span>
      <Kbd>{commandShortcut}</Kbd>
    </button>
  )
}
