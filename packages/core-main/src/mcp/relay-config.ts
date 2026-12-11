export interface RelayPaths {
  relayPath: string
  socketPath: string
}

/** The server entry Claude Code uses to start the relay. */
export function relayServerConfig({ relayPath, socketPath }: RelayPaths) {
  return {
    type: 'stdio' as const,
    command: process.execPath,
    args: [relayPath, socketPath],
    env: { ELECTRON_RUN_AS_NODE: '1' },
  }
}
