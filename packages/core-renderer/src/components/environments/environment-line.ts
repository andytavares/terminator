import type { Environment } from '../../../../core-shared/src/schemas/environment.schema'

/** The environment line of an Inbox card, as parts: the words, the link, the blocked count. */
export interface EnvironmentLine {
  text: string
  url: string | null
  blocked: number
  /** Egress holds by proxy settings only, so a workload could bypass it. */
  proxyOnly: boolean
}

function wordsOf(env: Environment): string | null {
  switch (env.state) {
    case 'up':
      return 'Environment up'
    case 'starting':
      return 'Environment starting'
    case 'stopping':
      return 'Environment stopping'
    case 'failed':
      return env.reason ? `Environment failed · ${env.reason}` : 'Environment failed'
    case 'down':
      return null
  }
}

/** What a card says about its worktree's environment; null when it is stopped. */
export function environmentLineOf(env: Environment): EnvironmentLine | null {
  const text = wordsOf(env)
  if (text === null) return null
  return {
    text,
    url: env.state === 'up' ? env.url : null,
    blocked: env.blocked,
    proxyOnly: env.egress === 'proxy-only',
  }
}
