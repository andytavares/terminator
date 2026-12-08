// scripts/smoke-start.mjs waits for this line and keeps its own copy, since plain node cannot
// import TypeScript; tests/unit/scripts/smoke-start.spec.ts checks the two match.
export const STARTUP_ENDED = 'Startup ended'

/** Logs STARTUP_ENDED once every extension's activation has settled and the first window has loaded. */
export async function logStartupEnded(
  milestones: { extensionsActivated: Promise<unknown>; windowLoaded: Promise<unknown> },
  log: (line: string) => void
): Promise<void> {
  await Promise.all([milestones.extensionsActivated, milestones.windowLoaded])
  log(STARTUP_ENDED)
}
