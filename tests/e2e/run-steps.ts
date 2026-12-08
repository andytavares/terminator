import { test } from '@playwright/test'

/** A flow's steps, run in order, each titled with the behaviour it checks. */
export type Steps = Array<[title: string, run: () => Promise<void>]>

/** Runs the steps of one test in order. A flow that shares one app is one test, so no
 * test reads what another left behind. */
export async function runSteps(steps: Steps): Promise<void> {
  for (const [title, run] of steps) await test.step(title, run)
}
