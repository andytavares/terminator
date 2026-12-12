import React from 'react'
import { Kbd } from './Kbd'
import './extension-ui.css'

export interface CommandMenuOption {
  id: string
  name: string
  description: string
  /** What the command takes, such as "brief or path"; shown only in the `line` layout. */
  hint?: string
}

export interface CommandMenuProps {
  /** The listbox id: the text field's `aria-controls`. */
  id: string
  /** The accessible name, also shown as the caption. */
  label: string
  options: CommandMenuOption[]
  /** The typed text after `/`; the matching start of each name is marked. */
  match: string
  /** The index of the option the text field's `aria-activedescendant` points at. */
  highlight: number
  onPick: (index: number) => void
  /** `line`: one line per command, with its input hint at the end, and no caption. */
  layout?: 'stacked' | 'line'
}

function MarkedName({ name, match }: { name: string; match: string }): React.JSX.Element {
  const marked = name.toLowerCase().startsWith(match.toLowerCase()) ? match.length : 0
  return (
    <span className="tmui-command-menu__name">
      /{marked > 0 && <mark className="tmui-command-menu__match">{name.slice(0, marked)}</mark>}
      {name.slice(marked)}
    </span>
  )
}

function Options(props: CommandMenuProps): React.JSX.Element {
  const { id, label, options, match, highlight, onPick } = props
  return (
    <ul id={id} role="listbox" aria-label={label} className="tmui-command-menu__list">
      {options.map((option, index) => (
        <li
          key={option.id}
          id={option.id}
          role="option"
          aria-selected={index === highlight}
          className="tmui-command-menu__option"
          onMouseDown={(event) => {
            event.preventDefault()
            onPick(index)
          }}
        >
          <MarkedName name={option.name} match={match} />
          <span className="tmui-command-menu__description">{option.description}</span>
          {props.layout === 'line' && option.hint && (
            <em className="tmui-command-menu__hint">{option.hint}</em>
          )}
        </li>
      ))}
    </ul>
  )
}

function CommandMenuHints(): React.JSX.Element {
  return (
    <div className="tmui-command-menu__footer" aria-hidden="true">
      <span>
        <Kbd>↑</Kbd> <Kbd>↓</Kbd> move
      </span>
      <span>
        <Kbd>Tab</Kbd> or <Kbd>↵</Kbd> pick
      </span>
      <span>
        <Kbd>Esc</Kbd> close
      </span>
    </div>
  )
}

/** The `/` list above a text field. A combobox listbox: the field keeps focus and owns the keys and
 * the highlight, so this list never takes focus. The parent positions it. */
export function CommandMenu(props: CommandMenuProps): React.JSX.Element | null {
  if (props.options.length === 0) return null
  const line = props.layout === 'line'
  return (
    <div className={line ? 'tmui-command-menu tmui-command-menu--line' : 'tmui-command-menu'}>
      {!line && (
        <div className="tmui-command-menu__caption" aria-hidden="true">
          {props.label}
        </div>
      )}
      <Options {...props} />
      <CommandMenuHints />
    </div>
  )
}
