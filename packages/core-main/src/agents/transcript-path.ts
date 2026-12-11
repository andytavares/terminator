import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

function realPath(target: string): string {
  try {
    return realpathSync(target)
  } catch {
    return target
  }
}

/** Where Claude Code keeps a session's transcript: a folder named after the resolved working
 *  directory with every character that isn't a letter or digit replaced by `-`, so `/var/...`
 *  on macOS is `-private-var-...`. The rule is read off Claude Code's folders, not its docs. */
export function transcriptPathFor(cwd: string, sessionId: string, home = homedir()): string {
  const encoded = realPath(cwd).replace(/[^a-zA-Z0-9]/g, '-')
  return join(home, '.claude', 'projects', encoded, `${sessionId}.jsonl`)
}
