import { describe, it, expect, vi } from 'vitest'
import { stopEnvironment } from '../../../src/environments/stop-environment'
import type { EnvironmentService } from '../../../src/environments/environment-service'

vi.mock('../../../src/logger.js', () => ({ logger: { warn: vi.fn(), error: vi.fn() } }))

const WORKTREE = '/repo/.claude/worktrees/web'

const serviceWith = (down: EnvironmentService['down']) => async () =>
  ({ down }) as EnvironmentService

describe('stopEnvironment', () => {
  it('stops the environment of the worktree', async () => {
    const down = vi.fn().mockResolvedValue(null)
    await stopEnvironment(WORKTREE, serviceWith(down))
    expect(down).toHaveBeenCalledWith(WORKTREE)
  })

  it('resolves when the environment cannot be stopped', async () => {
    const down = vi.fn().mockRejectedValue(new Error('VM is gone'))
    await expect(stopEnvironment(WORKTREE, serviceWith(down))).resolves.toBeUndefined()
  })

  it('resolves when environments have not started', async () => {
    const notStarted = async (): Promise<EnvironmentService> => {
      throw new Error('Environments have not started.')
    }
    await expect(stopEnvironment(WORKTREE, notStarted)).resolves.toBeUndefined()
  })
})
