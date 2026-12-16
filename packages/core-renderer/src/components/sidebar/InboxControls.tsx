import React, { useState } from 'react'
import { Check, MessageSquarePlus, Plus, SlidersHorizontal } from 'lucide-react'
import { IconButton, Menu, MenuItem } from '@terminator/extension-ui'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { useExtensionRegistry, type WorkspaceTabRegistration } from '../../extensions/registry'
import { useStartWorkStore } from '../home/start-work'
import { startChat } from '../../terminal/chat'
import { SidebarSearch } from './SidebarSearch'
import type { InboxFilter } from './inbox'

export interface Repo {
  /** The workspace id, which opens the repo's extension tabs. */
  id: string
  root: string
  name: string
  /** The workspace's swatch colour. */
  color: string
}

export type SelectWorkspaceTab = (workspaceId: string, tabId: string) => void

export interface ControlsProps {
  filter: InboxFilter
  onChange: (filter: InboxFilter) => void
  repos: readonly Repo[]
  onSelectWorkspaceTab: SelectWorkspaceTab
}

/** Search on a row of its own; under it the count line (`children`), Filter, New chat and Start work. */
export function InboxControls(
  props: ControlsProps & { children: React.ReactNode }
): React.JSX.Element {
  const { filter, onChange, children } = props
  return (
    <div className="inbox__controls">
      <SidebarSearch
        query={filter.text}
        placeholder="Search work"
        onChange={(text) => onChange({ ...filter, text })}
        onClear={() => onChange({ ...filter, text: '' })}
      />
      {children}
      <FilterButton {...props} />
      <IconButton
        icon={MessageSquarePlus}
        label="New chat"
        description="New chat (⌘⌥N)"
        onClick={() => void startChat()}
      />
      <IconButton
        icon={Plus}
        label="Start work"
        description="Start work (⌘N)"
        onClick={() => useStartWorkStore.getState().openLauncher()}
      />
    </div>
  )
}

/** The Filter button; its menu picks the repo, then lists the extensions' repo tabs. A tab under
 * All repos first asks which repo. */
function FilterButton(props: ControlsProps): React.JSX.Element {
  const { filter, repos, onSelectWorkspaceTab } = props
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState<WorkspaceTabRegistration | null>(null)
  const repo = repos.find((r) => r.root === filter.repoRoot) ?? null
  return (
    <span className="inbox__anchor">
      <IconButton
        icon={SlidersHorizontal}
        label="Filter"
        pressed={repo !== null}
        onClick={() => setOpen(true)}
      />
      {open && (
        <FilterMenu {...props} repo={repo} onClose={() => setOpen(false)} onAskRepo={setPicking} />
      )}
      {picking && (
        <RepoMenu
          label={`Open ${picking.label} for`}
          repos={repos}
          onPick={(picked) => onSelectWorkspaceTab(picked.id, picking.id)}
          onClose={() => setPicking(null)}
        />
      )}
    </span>
  )
}

interface FilterMenuProps extends ControlsProps {
  repo: Repo | null
  onClose: () => void
  onAskRepo: (tab: WorkspaceTabRegistration) => void
}

function FilterMenu(props: FilterMenuProps): React.JSX.Element {
  const { repo, onClose, onAskRepo, onSelectWorkspaceTab } = props
  return (
    <Menu label="Filter" align="end" onDismiss={onClose}>
      <RepoItems {...props} onPicked={onClose} />
      <TabItems
        repo={repo}
        onSelect={onSelectWorkspaceTab}
        onPicked={onClose}
        onAskRepo={onAskRepo}
      />
    </Menu>
  )
}

interface MenuChoiceProps {
  selected: boolean
  onSelect: () => void
  children: React.ReactNode
}

/** A menu item with a check after the label when it is the current choice. */
function ChoiceItem({ selected, onSelect, children }: MenuChoiceProps): React.JSX.Element {
  return (
    <MenuItem className="inbox__menu-item" onSelect={onSelect}>
      {children}
      {selected && <Check role="img" aria-label="Selected" />}
    </MenuItem>
  )
}

/** All repos, then each repo; the chosen one is checked. */
function RepoItems({
  filter,
  onChange,
  repos,
  onPicked,
}: ControlsProps & { onPicked: () => void }) {
  const choose = (repoRoot: string | null) => () => {
    onPicked()
    onChange({ ...filter, repoRoot })
  }
  return (
    <>
      <ChoiceItem selected={filter.repoRoot === null} onSelect={choose(null)}>
        All workspaces
      </ChoiceItem>
      {repos.map((repo) => (
        <ChoiceItem
          key={repo.root}
          selected={filter.repoRoot === repo.root}
          onSelect={choose(repo.root)}
        >
          {repo.name}
        </ChoiceItem>
      ))}
    </>
  )
}

interface TabItemsProps {
  /** The repo the filter shows; null for All repos. */
  repo: Repo | null
  onSelect: SelectWorkspaceTab
  onPicked: () => void
  /** Called with the tab when there is no repo to open it on. */
  onAskRepo: (tab: WorkspaceTabRegistration) => void
}

/** One item per extension's repo tab, as on the tree's repo header, below the repos. */
function TabItems(props: TabItemsProps): React.JSX.Element | null {
  const tabs = useExtensionRegistry((s) => s.workspaceTabs)
  if (tabs.size === 0) return null
  return (
    <>
      <div role="separator" className="inbox__menu-separator" />
      {Array.from(tabs.values()).map((tab) => (
        <TabItem key={tab.id} tab={tab} {...props} />
      ))}
    </>
  )
}

/** Opens the tab on the filtered repo; with All repos, first asks which repo. */
function TabItem({
  tab,
  repo,
  onSelect,
  onPicked,
  onAskRepo,
}: TabItemsProps & { tab: WorkspaceTabRegistration }) {
  const pressed = useWorkspaceTabOpen(tab.id, repo)
  return (
    <MenuItem
      className="inbox__menu-item"
      onSelect={() => {
        onPicked()
        if (repo) onSelect(repo.id, tab.id)
        else onAskRepo(tab)
      }}
    >
      {repo ? `${tab.label}: ${repo.name}` : tab.label}
      {pressed && <Check role="img" aria-label="Open" />}
    </MenuItem>
  )
}

interface RepoMenuProps {
  label: string
  repos: readonly Repo[]
  onPick: (repo: Repo) => void
  onClose: () => void
}

/** Every repo by name; picking one closes the menu. */
function RepoMenu({ label, repos, onPick, onClose }: RepoMenuProps): React.JSX.Element {
  return (
    <Menu label={label} align="end" onDismiss={onClose}>
      {repos.map((repo) => (
        <MenuItem
          key={repo.id}
          onSelect={() => {
            onClose()
            onPick(repo)
          }}
        >
          {repo.name}
        </MenuItem>
      ))}
    </Menu>
  )
}

/** Whether the tab is showing on this repo now. */
function useWorkspaceTabOpen(tabId: string, repo: Repo | null): boolean {
  const activeTabId = useExtensionRegistry((s) => s.activeWorkspaceTabId)
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId)
  return repo !== null && activeTabId === tabId && activeWorkspaceId === repo.id
}
