import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// This spec file's directories, which packages/test-support/setup.ts removes after the file's own hooks.
// Each spec file has its own copy of this module, so it never removes another's.
const made: string[] = []

/** A new directory `<os temp dir>/<prefix>XXXXXX`, removed after the spec file ends. Named by its
 * real path: macOS's temp directory is a symlink, and a child process reports the target. */
export function makeTempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  made.push(dir)
  return dir
}

/** Removes every directory makeTempDir made. No retries: a directory still being written to has a
 * child process its spec did not await, and rmSync's error names the path. */
export function removeTempDirs(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}
