import React from 'react'
import { createPortal } from 'react-dom'
import { Menu, MenuItem, type MenuItemProps } from '@terminator/extension-ui'

export interface ContextMenuItem extends Pick<MenuItemProps, 'icon' | 'shortcut'> {
  label: string
  onSelect: () => void
  /** Renders the item in the destructive style. */
  danger?: boolean
  /** Draws a separator immediately above this item. */
  separatorBefore?: boolean
}

interface ContextMenuProps {
  x: number
  y: number
  items: ContextMenuItem[]
  onDismiss: () => void
  /** The thing the menu acts on: its name, shown above the items. */
  title?: string
}

/** Drawn in the document body, so the row it opened from does not receive its clicks. The native
 * popover closes it on Escape or a click outside, and closes any other menu that was open. */
export function ContextMenu(props: ContextMenuProps): React.JSX.Element {
  const { x, y, items, onDismiss, title } = props
  return createPortal(
    <div
      // The portal still bubbles through the React tree: the row behind must not act too.
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {/* Keyed by the point: a right-click elsewhere while it is open must reopen it there, not
          leave the shown popover for the browser to light-dismiss on that click's release. */}
      <Menu
        key={`${x},${y}`}
        label={title ?? 'Actions'}
        className="ctx-menu"
        at={{ x, y }}
        onDismiss={onDismiss}
      >
        {title !== undefined && (
          <div className="ctx-menu__title" aria-hidden="true">
            {title}
          </div>
        )}
        <MenuItems items={items} />
      </Menu>
    </div>,
    document.body
  )
}

function MenuItems({ items }: { items: ContextMenuItem[] }): React.JSX.Element {
  return (
    <>
      {items.map((item) => (
        <React.Fragment key={item.label}>
          {item.separatorBefore && <div role="separator" className="ctx-menu__separator" />}
          <MenuItem
            className={`ctx-menu__item${item.danger ? ' ctx-menu__item--danger' : ''}`}
            icon={item.icon}
            shortcut={item.shortcut}
            onSelect={item.onSelect}
          >
            {item.label}
          </MenuItem>
        </React.Fragment>
      ))}
    </>
  )
}
