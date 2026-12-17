import React from 'react'
import { recordUse } from '../../usage/record'
import type { Theme } from '../../../../core-shared/src/schemas/settings.schema'

const THEMES: Array<{ value: Theme; label: string }> = [
  { value: 'dark', label: 'Night' },
  { value: 'light', label: 'Day' },
  { value: 'system', label: 'Match the system' },
]

interface ThemeChoicesProps {
  checked: Theme | undefined
  onChange: (theme: Theme) => void
}

function pick(theme: Theme, onChange: (theme: Theme) => void): void {
  recordUse('core.settings.theme')
  onChange(theme)
}

/** The Night, Day and Match the system radios of a settings section's theme field. */
export function ThemeChoices({ checked, onChange }: ThemeChoicesProps): React.JSX.Element {
  return (
    <>
      {THEMES.map(({ value, label }) => (
        <label key={value} className="settings-section__radio">
          <input
            type="radio"
            value={value}
            checked={checked === value}
            onChange={() => pick(value, onChange)}
          />
          {label}
        </label>
      ))}
    </>
  )
}

/** The same three choices as cards, each with a small picture of the theme above its radio. */
export function ThemeCards({ checked, onChange }: ThemeChoicesProps): React.JSX.Element {
  return (
    <div className="theme-cards" role="radiogroup" aria-label="Theme">
      {THEMES.map(({ value, label }) => (
        <label key={value} className="theme-card">
          <ThemePreview theme={value} />
          <span className="theme-card__choice">
            <input
              type="radio"
              name="theme"
              value={value}
              aria-label={label}
              checked={checked === value}
              onChange={() => pick(value, onChange)}
            />
            {label}
          </span>
        </label>
      ))}
    </div>
  )
}

/** A small picture of the theme: the shell, a page on it, a line of text and an ask card. */
function ThemePreview({ theme }: { theme: Theme }): React.JSX.Element {
  return (
    <span
      className={`theme-card__preview theme-card__preview--${theme}`}
      data-theme={theme === 'light' ? 'light' : undefined}
      aria-hidden="true"
    >
      <span className="theme-card__page">
        <span className="theme-card__line" />
        <span className="theme-card__ask" />
      </span>
    </span>
  )
}
