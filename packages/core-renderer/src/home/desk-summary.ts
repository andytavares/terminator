import type { HomeAsk } from '../../../core-shared/src/schemas/home-feed.schema'
import type { WorkThread } from './work-threads'

export interface DeskCounts {
  yourMove: number
  waitingOnOthers: number
  failingChecks: number
}

/** The numbers in the Desk's header line; the view leaves out any that is zero. */
export function deskCounts(asks: readonly HomeAsk[], threads: readonly WorkThread[]): DeskCounts {
  const live = threads.filter((t) => !t.archived)
  return {
    yourMove: asks.length,
    waitingOnOthers: live.filter((t) => t.state === 'waiting').length,
    failingChecks: threads
      .flatMap((t) => t.facets)
      .filter((f) => f.kind === 'pull-request' && f.tone === 'bad').length,
  }
}
