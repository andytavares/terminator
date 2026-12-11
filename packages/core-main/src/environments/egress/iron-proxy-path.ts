import { accessSync, constants } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { app } from 'electron'

function isExecutable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function onPath(): string | undefined {
  return (process.env.PATH ?? '')
    .split(path.delimiter)
    .map((directory) => path.join(directory, 'iron-proxy'))
    .find(isExecutable)
}

/** iron-proxy: an extra resource when packaged; in development `IRON_PROXY_PATH`, then PATH,
 * then `~/.local/bin`. */
export function ironProxyPath(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, 'iron-proxy', 'iron-proxy')
  return (
    process.env.IRON_PROXY_PATH ?? onPath() ?? path.join(homedir(), '.local', 'bin', 'iron-proxy')
  )
}
