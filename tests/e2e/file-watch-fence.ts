import { expect } from '@playwright/test'

/**
 * Writes a fence again on every look until the app reports it. macOS arms a file watch a moment
 * after `fs.watch` returns and no API says when, so a write in that moment has no event; once one
 * fence write is reported, the watch is armed. The fence is a file no check reads, so writing it
 * again changes nothing under test. Same idea as passFence in
 * packages/core-main/tests/integration/fs/watch-and-git.spec.ts.
 */
export async function writeFenceUntilReported(
  writeFence: (look: number) => void,
  reported: () => Promise<boolean>
): Promise<void> {
  let look = 0
  await expect
    .poll(async () => {
      writeFence(++look)
      return reported()
    })
    .toBe(true)
}
