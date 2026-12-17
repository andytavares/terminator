import { useEffect, useState } from 'react'
import { RelativeTime } from '@terminator/extension-ui'
import { gitAPI } from '../api/git'
import type { RecentCommit } from '../git/git-service'
import { useGitStore } from '../stores/git.store'

/** The branch's last commits under the commit box. It reads them again whenever status changes. */
export function RecentCommits({ repoRoot }: { repoRoot: string }) {
  const status = useGitStore((s) => s.status)
  const [commits, setCommits] = useState<RecentCommit[]>([])
  useEffect(() => {
    let live = true
    void gitAPI.recentCommits(repoRoot).then((answer) => {
      if (live) setCommits('commits' in answer ? answer.commits : [])
    })
    return () => {
      live = false
    }
  }, [repoRoot, status])
  if (commits.length === 0) return null
  return (
    <section className="git-recent">
      <h3 className="git-recent__title">Recent on this branch</h3>
      <ul className="git-recent__list" aria-label="Recent on this branch">
        {commits.map((commit) => (
          <li key={commit.hash} className="git-recent__row">
            <code className="git-recent__hash">{commit.hash}</code>
            <span className="git-recent__subject">{commit.subject}</span>
            <span className="git-recent__time">
              <RelativeTime value={commit.committedAt * 1000} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
