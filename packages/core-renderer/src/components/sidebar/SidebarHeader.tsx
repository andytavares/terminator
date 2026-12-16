import React from 'react'
import { MessageSquarePlus, Plus } from 'lucide-react'
import { IconButton } from '@terminator/extension-ui'
import { startChat } from '../../terminal/chat'
import { SidebarSearch } from './SidebarSearch'
import './SidebarHeader.css'

interface SidebarHeaderProps {
  onSearchFocus: () => void
  onAddWorkspace: () => void
  searchQuery: string
  onSearchChange: (q: string) => void
  onSearchClear: () => void
  /** The Filter and Display menus, which act on the list below. */
  children?: React.ReactNode
}

export function SidebarHeader({
  onAddWorkspace,
  searchQuery,
  onSearchChange,
  onSearchClear,
  children,
}: SidebarHeaderProps): React.JSX.Element {
  return (
    <div className="sidebar-header">
      <div className="sidebar-header__search-row">
        <SidebarSearch query={searchQuery} onChange={onSearchChange} onClear={onSearchClear} />
        {children}
        <NewChatButton />
        <button
          className="sidebar-header__add"
          onClick={onAddWorkspace}
          title="New workspace"
          aria-label="New workspace"
        >
          <Plus />
        </button>
      </div>
    </div>
  )
}

function NewChatButton(): React.JSX.Element {
  return (
    <IconButton
      icon={MessageSquarePlus}
      size="sm"
      label="New chat"
      description="New chat (⌘⌥N)"
      onClick={() => void startChat()}
    />
  )
}
