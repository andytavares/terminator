import { describe, it, expect, vi } from 'vitest'
import { stopEnvironment } from '../../../src/environments/stop-environment'
import type { EnvironmentService } from '../../../src/environments/environment-service'

vi.mock('../../../src/logger.js', () => ({ logger: { warn: vi.fn(), error: vi.fn() } }))

const WORKTREE = '/repo/.claude/worktrees/web'

const serviceWith = (remove: EnvironmentService['remove']) => async () =>
  ({ remove }) as EnvironmentService

describe('stopEnvironment', () => {
  it('removes the environment of the worktree', async () => {
    const remove = vi.fn().mockResolvedValue(undefined)
    await stopEnvironment(WORKTREE, serviceWith(remove))
    expect(remove).toHaveBeenCalledWith(WORKTREE)
  })

  it('resolves when the environment cannot be stopped', async () => {
    const remove = vi.fn().mockRejectedValue(new Error('VM is gone'))
    await expect(stopEnvironment(WORKTREE, serviceWith(remove))).resolves.toBeUndefined()
  })

  it('resolves when environments have not started', async () => {
    const notStarted = async (): Promise<EnvironmentService> => {
      throw new Error('Environments have not started.')
    }
    await expect(stopEnvironment(WORKTREE, notStarted)).resolves.toBeUndefined()
  })
})
