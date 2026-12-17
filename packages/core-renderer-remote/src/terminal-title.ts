import type { TerminalSession } from './api/remote-client'

export function basename(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path
}

/** The task a terminal works on, or its folder's name while the desktop has not titled it. */
export function terminalTitle(terminal: TerminalSession): string {
  return terminal.tabTitle ?? basename(terminal.cwd)
}
