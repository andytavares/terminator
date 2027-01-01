import { basename } from 'node:path'
import { logger } from '../logger.js'
import type { EnvironmentService } from './environment-service.js'
import { hasEnvironmentSpec } from './spec.js'
import { startedService } from './stop-environment.js'

// A new worktree whose project describes an environment gets an offer to start it. Nothing
// starts on its own: a VM costs memory the person may want for something else.

export interface EnvironmentOffer {
  worktree: string
  title: string
  message: string
  start: () => Promise<void>
}

async function notifyByNotification(offer: EnvironmentOffer): Promise<void> {
  const { notificationManager } = await import('../notifications/notification-manager.js')
  const { openDestination } = await import('../notifications/open-destination.js')
  notificationManager.create({
    type: 'info',
    key: 'environments.offer',
    title: offer.title,
    message: offer.message,
    onClick: openDestination({ kind: 'environment', worktree: offer.worktree }),
    actions: [{ id: 'start', label: 'Start environment', handler: () => void offer.start() }],
  })
}

/** Offers to start the environment of `worktree` when it has a spec and none runs. Never throws. */
export async function offerEnvironment(
  worktree: string,
  service: () => Promise<EnvironmentService> = startedService,
  notify: (offer: EnvironmentOffer) => void | Promise<void> = notifyByNotification
): Promise<void> {
  try {
    if (!(await hasEnvironmentSpec(worktree))) return
    const environments = await service()
    if (!(await environments.availability()).ok) return
    const current = await environments.status(worktree)
    if (current?.state === 'up' || current?.state === 'starting') return
    await notify({
      worktree,
      title: 'Start an environment?',
      message: `${basename(worktree)} has a devcontainer.json. Its checks and preview can run in a VM.`,
      start: async () => void (await environments.up(worktree)),
    })
  } catch (error) {
    logger.warn('could not offer an environment for the new worktree', {
      worktree,
      error: String(error),
    })
  }
}
