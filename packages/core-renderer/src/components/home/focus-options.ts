import type { WorkKey } from '../../../../core-shared/src/schemas/home-feed.schema'
import type { WorkThread } from '../../home/work-threads'

/** What a thread points at: the ticket or the branch an extension named, when it has one.
 * @internal */
export function workKeyOfThread(thread: WorkThread): WorkKey | undefined {
  const [tracker, ticket] = thread.key.split(/:(.*)/s)
  if (thread.ticketKey && tracker === 'linear' && ticket) {
    return { tracker, key: ticket }
  }
  return thread.facets[0]?.workKey
}
