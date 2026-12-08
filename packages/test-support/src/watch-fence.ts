import { writeFileSync } from 'node:fs'
import { expect } from 'vitest'

/** The look interval for a watch that batches a burst (FsWatcherService waits for 100 ms of quiet):
 * looking less often than that, a look's write never keeps the burst open. */
export const BATCHED_WATCH_LOOK_MS = 120

/** Writes `fence` on each look until `reported()` holds: macOS arms a watch a moment after `fs.watch`
 * returns, and no API says when. Only the fence, a file no check reads, is written again; make the
 * change under test once, after this resolves. */
export async function passWatchFence(
  fence: string,
  reported: () => boolean,
  lookIntervalMs = 20
): Promise<void> {
  let look = 0
  await expect
    .poll(
      () => {
        const passed = reported()
        if (!passed) writeFileSync(fence, String(++look))
        return passed
      },
      { interval: lookIntervalMs }
    )
    .toBe(true)
}
