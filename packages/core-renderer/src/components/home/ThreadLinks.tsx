import React from 'react'
import { Button } from '@terminator/extension-ui'
import { useIntegrationsStore } from '../../stores/integrations.store'
import { pullRequestOf } from './thread-format'
import { openLinkExternally } from './thread-actions'
import type { WorkThread } from '../../home/work-threads'

const TRACKER_NAMES: Record<string, string> = { linear: 'Linear' }

/** The work's pull request, its other results and its ticket, each opened in the browser. */
export function LinkButtons({ thread }: { thread: WorkThread }): React.JSX.Element {
  const pr = pullRequestOf(thread)
  const issue = useIntegrationsStore((s) => s.issuesByKey.get(thread.key))
  return (
    <>
      {pr?.url && (
        <Button size="sm" onClick={() => openLinkExternally(pr.url as string)}>
          {`Open pull request #${pr.number}`}
        </Button>
      )}
      {thread.links.map((link) => (
        <Button key={link.url} size="sm" onClick={() => openLinkExternally(link.url)}>
          {link.label}
        </Button>
      ))}
      {issue && (
        <Button size="sm" variant="ghost" onClick={() => openLinkExternally(issue.url)}>
          {`Open in ${TRACKER_NAMES[issue.tracker] ?? 'tracker'}`}
        </Button>
      )}
    </>
  )
}
