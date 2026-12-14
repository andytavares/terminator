#!/usr/bin/env node
// node scripts/build-without-warnings.mjs: runs `npm run build` and fails when it prints a warning,
// such as a chunk past its chunkSizeWarningLimit budget (ADR 071). Pull requests run it in the
// E2E build and main runs it in macOS Start, so a budget overrun fails before it reaches main.
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'

// Rolldown's [EVAL] and [INEFFECTIVE_DYNAMIC_IMPORT] notices match none of these: the build has
// always printed them.
const WARNING = /\(!\)|\[plugin |\[WARNING\]|⚠|is not exported by|externalized for browser/

/** The lines of a build log that are warnings. */
export function buildWarnings(log) {
  return log.split('\n').filter((line) => WARNING.test(line))
}

function main() {
  let log = ''
  const build = spawn('npm', ['run', 'build'], { stdio: ['inherit', 'pipe', 'pipe'] })
  build.stdout.on('data', (chunk) => {
    process.stdout.write(chunk)
    log += chunk
  })
  build.stderr.on('data', (chunk) => {
    process.stderr.write(chunk)
    log += chunk
  })
  build.on('close', (code) => {
    if (code !== 0) process.exit(code ?? 1)
    const warnings = buildWarnings(log)
    if (warnings.length === 0) return
    console.error(warnings.join('\n'))
    console.error('::error::npm run build printed the warnings above')
    process.exit(1)
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
