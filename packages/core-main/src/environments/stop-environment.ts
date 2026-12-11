import { logger } from '../logger.js'
import type { EnvironmentService } from './environment-service.js'

// Removing a worktree removes its environment first: the VM, its volumes and its image. An
// environment that will not stop must not keep the worktree from going, so every failure is
// logged and swallowed here.

/** The running service, loaded on first use. */
export const startedService = async (): Promise<EnvironmentService> =>
  // Loaded on use: the instance pulls in Electron, which a plain git module must not.
  (await import('./environments-instance.js')).environmentService()

/** Removes the environment of `worktree`, if it has one. Never throws. */
export async function stopEnvironment(
  worktree: string,
  service: () => Promise<EnvironmentService> = startedService
): Promise<void> {
  try {
    await (await service()).remove(worktree)
  } catch (error) {
    logger.warn('environment could not be stopped before its worktree was removed', {
      worktree,
      error: String(error),
    })
  }
}
