import React from 'react'
import { recordUse } from '../../usage/record'
import type { Theme } from '../../../../core-shared/src/schemas/settings.schema'

const THEMES: Array<{ value: Theme; label: string }> = [
  { value: 'system', label: 'Match system' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
]

interface ThemeChoicesProps {
  checked: Theme | undefined
  onChange: (theme: Theme) => void
}

/** The Match system, Dark and Light radios of a settings section's theme field. */
export function ThemeChoices({ checked, onChange }: ThemeChoicesProps): React.JSX.Element {
  return (
    <>
      {THEMES.map(({ value, label }) => (
        <label key={value} className="settings-section__radio">
          <input
            type="radio"
            value={value}
            checked={checked === value}
            onChange={() => {
              recordUse('core.settings.theme')
              onChange(value)
            }}
          />
          {label}
        </label>
      ))}
    </>
  )
}
