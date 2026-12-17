import React from 'react'

/** The repository the review page shows; the empty value is every repository. */
export function RepoFilter({
  repos,
  value,
  onChange,
}: {
  repos: string[]
  value: string
  onChange: (repo: string) => void
}): React.JSX.Element {
  return (
    <select aria-label="Repository" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">All repositories</option>
      {repos.map((repo) => (
        <option key={repo} value={repo}>
          {repo}
        </option>
      ))}
    </select>
  )
}
