import React, { useLayoutEffect, useRef, useState } from 'react'
import { GlobalSettings, type GlobalPage } from './GlobalSettings'

const FIELD = '.settings-section__field'
const FIELD_TEXT = '.settings-section__label, .settings-section__hint'

/** The search box at the top of the panel. */
export function SettingsSearchField({
  query,
  onChange,
}: {
  query: string
  onChange: (query: string) => void
}): React.JSX.Element {
  return (
    <input
      type="search"
      className="settings-section__input settings-panel__search"
      aria-label="Search settings"
      placeholder="Search settings"
      value={query}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

interface SettingsSearchResultsProps {
  query: string
  pages: Array<{ label: string; page: GlobalPage }>
}

/** Every page's fields under the page name; a field whose label and help miss the query is hidden. */
export function SettingsSearchResults({
  query,
  pages,
}: SettingsSearchResultsProps): React.JSX.Element {
  const results = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(0)
  useLayoutEffect(() => {
    if (results.current) setShown(hideMisses(results.current, query))
  }, [query])
  return (
    <div ref={results} className="settings-search">
      {shown === 0 && <p className="settings-section__empty">{`No settings match "${query}"`}</p>}
      {pages.map(({ label, page }) => (
        <section key={page} aria-label={label} data-settings-page>
          <h3 className="settings-search__page">{label}</h3>
          <GlobalSettings page={page} />
        </section>
      ))}
    </div>
  )
}

// The pages render as they always do, so search filters their markup rather than a second
// list of labels that would drift from it.
function hideMisses(results: HTMLElement, query: string): number {
  const needle = query.trim().toLowerCase()
  let shown = 0
  for (const page of results.querySelectorAll<HTMLElement>('[data-settings-page]')) {
    const fields = Array.from(page.querySelectorAll<HTMLElement>(FIELD))
    for (const field of fields) field.hidden = !fieldText(field).includes(needle)
    const pageShown = fields.filter((field) => !field.hidden).length
    page.hidden = pageShown === 0
    shown += pageShown
  }
  return shown
}

function fieldText(field: HTMLElement): string {
  const parts = Array.from(field.querySelectorAll(FIELD_TEXT), (part) => part.textContent ?? '')
  return parts.join(' ').toLowerCase()
}
