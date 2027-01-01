import React, { useState } from 'react'
import { Bot, Check, ChevronDown, Cpu, Gauge } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { AgentConfigOption } from '@terminator/extension-sdk'
import { Menu, MenuItem } from '@terminator/extension-ui'
import { recordUse } from '../../usage/record'
import { useAgentConfig } from './use-agent-transcript'
import './AgentConfigPickers.css'

/** The settings the composer bar offers, in the order it shows them. */
const PICKED: ReadonlyArray<{ id: string; icon: LucideIcon }> = [
  { id: 'agent', icon: Bot },
  { id: 'model', icon: Cpu },
  { id: 'effort', icon: Gauge },
]

/** A menu longer than this starts with a filter field. */
const FILTER_FROM = 10

function currentName(option: AgentConfigOption): string {
  return option.options.find((o) => o.value === option.currentValue)?.name ?? option.currentValue
}

/** The agent's own settings: Agent, Model and Effort, for the ones this session offers. A pick
 * goes to the agent; the button shows the new choice once the agent answers with it. */
export function AgentConfigPickers({ sessionId }: { sessionId: string }): React.JSX.Element | null {
  const configOptions = useAgentConfig(sessionId)
  const { refused, setRefused, choose } = useConfigChoice(sessionId)
  const picked = PICKED.flatMap(({ id, icon }) => {
    const option = configOptions.find((o) => o.id === id)
    return option ? [{ option, icon }] : []
  })
  if (picked.length === 0) return null
  return (
    <div className="agent-config">
      {picked.map(({ option, icon }) => (
        <ConfigPicker
          key={option.id}
          option={option}
          icon={icon}
          onChoose={choose}
          onOpen={() => setRefused(null)}
        />
      ))}
      {refused && <span className="agent-config__refused">{refused} didn't change.</span>}
    </div>
  )
}

/** Sends a pick to the agent, and names the setting the agent refused, if it did. */
function useConfigChoice(sessionId: string) {
  const [refused, setRefused] = useState<string | null>(null)
  const choose = async (option: AgentConfigOption, value: string): Promise<void> => {
    recordUse(`core.agent.set-config.${option.id}`, 'click', {
      declare: { label: `Change the agent's ${option.id}`, kind: 'control', source: 'core' },
    })
    const answer = await window.electronAPI.agents.setConfig({
      sessionId,
      configId: option.id,
      value,
    })
    setRefused('data' in answer && answer.data ? null : option.name)
  }
  return { refused, setRefused, choose }
}

interface ConfigPickerProps {
  option: AgentConfigOption
  icon: LucideIcon
  onChoose: (option: AgentConfigOption, value: string) => Promise<void>
  /** Opening a menu is a new try, so an earlier refusal stops showing. */
  onOpen: () => void
}

function ConfigPicker(props: ConfigPickerProps): React.JSX.Element {
  const { option, icon, onChoose } = props
  const [open, setOpen] = useState(false)
  const openMenu = (): void => {
    props.onOpen()
    setOpen(true)
  }
  return (
    <span className="agent-config__anchor">
      <PickerButton option={option} icon={icon} open={open} onClick={openMenu} />
      {open && (
        <ConfigMenu
          option={option}
          onClose={() => setOpen(false)}
          onChoose={(value) => void onChoose(option, value)}
        />
      )}
    </span>
  )
}

interface PickerButtonProps {
  option: AgentConfigOption
  icon: LucideIcon
  open: boolean
  onClick: () => void
}

function PickerButton({ option, icon: Icon, open, onClick }: PickerButtonProps): React.JSX.Element {
  const name = currentName(option)
  return (
    <button
      type="button"
      className="agent-config__button"
      aria-label={`${option.name}: ${name}`}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
      <span>{name}</span>
      <ChevronDown aria-hidden="true" />
    </button>
  )
}

interface ConfigMenuProps {
  option: AgentConfigOption
  onClose: () => void
  onChoose: (value: string) => void
}

function ConfigMenu({ option, onClose, onChoose }: ConfigMenuProps): React.JSX.Element {
  const [filter, setFilter] = useState('')
  const shown = option.options.filter((o) => o.name.toLowerCase().includes(filter.toLowerCase()))
  return (
    <Menu label={option.name} className="agent-config__menu" onDismiss={onClose}>
      {option.options.length > FILTER_FROM && (
        <FilterField label={option.name} value={filter} onChange={setFilter} />
      )}
      {shown.map((o) => (
        <MenuItem
          key={o.value}
          className="agent-config__item"
          onSelect={() => {
            onClose()
            onChoose(o.value)
          }}
        >
          <span className="agent-config__choice">
            {o.name}
            {o.description && <small>{o.description}</small>}
          </span>
          {o.value === option.currentValue && <Check role="img" aria-label="Selected" />}
        </MenuItem>
      ))}
      {shown.length === 0 && <p className="agent-config__note">No matches</p>}
      <p className="agent-config__note">Applies from the next turn.</p>
    </Menu>
  )
}

function FilterField(props: {
  label: string
  value: string
  onChange: (value: string) => void
}): React.JSX.Element {
  return (
    <input
      type="text"
      className="agent-config__filter"
      aria-label={`Filter ${props.label}`}
      placeholder="Filter"
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    />
  )
}
