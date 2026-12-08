import { expect } from '@playwright/test'

// macOS arms a file watch a moment after fs.watch returns, and no API says when. So the fence
// file, which no check reads, is written on each look until one write is reported.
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
