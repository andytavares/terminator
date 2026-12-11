import { useActiveScope } from './use-active-scope'
import { environmentForWorktree, useEnvironmentsStore } from '../stores/environments.store'
import type { Environment } from '../../../core-shared/src/schemas/environment.schema'

/** The environment of the worktree on screen, once it is up and has a URL; else null. */
export function useRunningEnvironment(): Environment | null {
  const { repoRoot } = useActiveScope()
  const env = useEnvironmentsStore((s) => environmentForWorktree(s.environments, repoRoot))
  return env?.state === 'up' && env.url !== null ? env : null
}
