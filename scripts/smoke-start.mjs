#!/usr/bin/env node
// node scripts/smoke-start.mjs dev | preview | exec <app>: starts the app on a fresh profile,
// checks it came up whole (App ready, every extension activated, no error) and quits it.
// What it checks and why: docs/CONTRIBUTING.md, "Check that the app starts".

import { execFileSync, spawn } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  watch,
} from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const STARTUP_DEADLINE_MS = 300_000
const EXIT_DEADLINE_MS = 15_000
// The main process logs this once every extension has activated and the first window has
// loaded. A copy of STARTUP_ENDED in packages/core-main/src/startup-ended.ts: plain node
// cannot import TypeScript, and tests/unit/scripts/smoke-start.spec.ts checks the two match.
export const STARTUP_ENDED = 'Startup ended'

/** The id in each extensions/<name>/manifest.json. */
export function bundledExtensionIds(extensionsDirectory) {
  return readdirSync(extensionsDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(extensionsDirectory, entry.name, 'manifest.json'))
    .filter((manifest) => existsSync(manifest))
    .map((manifest) => JSON.parse(readFileSync(manifest, 'utf8')).id)
    .sort()
}

const ERROR_PATTERNS = [
  // A main-process log line at ERROR level (packages/core-main/src/logger.ts).
  /^\S+ ERROR \[.*$/gm,
  // Electron's report of an uncaught exception in main.
  /^.*(Uncaught Exception|A JavaScript error occurred in the main process).*$/gm,
  // A renderer's uncaught exception or rejection, as Chromium logs it.
  /^.*CONSOLE.*"Uncaught.*$/gm,
]

/** Every line of `output` that reports an error. */
export function errorLines(output) {
  return ERROR_PATTERNS.flatMap((pattern) => output.match(pattern) ?? [])
}

/** How far startup has got: whether main is ready and which extensions are not yet active. */
export function startupProgress(output, extensionIds) {
  return {
    ready: /\[main\] App ready\b/.test(output),
    inactive: extensionIds.filter((id) => !output.includes(`Extension ${id} activated`)),
  }
}

/** Why the run failed, one line each; empty when it passed. */
export function startupProblems(output, extensionIds) {
  const { ready, inactive } = startupProgress(output, extensionIds)
  return [
    ...(ready ? [] : ['the main process never logged "App ready"']),
    ...inactive.map((id) => `extension ${id} never logged that it activated`),
    ...errorLines(output).map((line) => `error: ${line.trim()}`),
  ]
}

/** The main log file: on macOS app.getPath('logs') is ~/Library/Logs/<app name>
 * (https://www.electronjs.org/docs/latest/api/app#appsetapplogspathpath), under the account's
 * home: Electron does not read HOME, so the app's own HOME does not move it. */
export function mainLogPath({ appName }) {
  return join(userInfo().homedir, 'Library', 'Logs', appName, 'terminator.log')
}

/** The command that starts the app for `mode`: electron-vite, or a packaged executable.
 * @param {{ mode: string, userDataDirectory: string, executable?: string }} options */
export function startCommand({ mode, userDataDirectory, executable }) {
  const appArguments = [`--user-data-dir=${userDataDirectory}`]
  if (mode === 'exec') return [executable, appArguments]
  // `--` for the arguments electron-vite hands Electron (https://electron-vite.org/guide/cli).
  return ['npm', ['run', mode, '--', '--', ...appArguments]]
}

function readFrom(path, offset) {
  if (!existsSync(path)) return ''
  return readFileSync(path).subarray(offset).toString('utf8')
}

function sizeOf(path) {
  return existsSync(path) ? readFileSync(path).length : 0
}

/** The app's environment: logging on, in the background (packages/core-main/src/background-mode.ts), so a
 * smoke run neither shows a window nor takes focus, and in a fresh `home`: the app writes hooks
 * into ~/.claude/settings.json, which must be neither the developer's nor different from CI's. */
export function launchEnvironment(env, home) {
  return { ...env, HOME: home, ELECTRON_ENABLE_LOGGING: '1', TERMINATOR_RUN_IN_BACKGROUND: '1' }
}

function launch([command, args], home) {
  const child = spawn(command, args, {
    cwd: REPO_ROOT,
    detached: true,
    env: launchEnvironment(process.env, home),
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const run = { child, output: '', exitCode: undefined, exited: undefined }
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => {
      run.output += chunk
      process.stdout.write(chunk)
    })
  }
  run.exited = new Promise((resolve) =>
    child.on('exit', (code, signal) => resolve((run.exitCode = code ?? signal)))
  )
  return run
}

/** Resolves once `read()` holds the main process's STARTUP_ENDED line; rejects, naming the exit,
 * when `exited` settles first. `watch(check)` calls `check` whenever the output may have grown
 * and returns the function that stops it. */
export function startupEnded({ read, watch, exited }) {
  const ended = () => read().includes(`[main] ${STARTUP_ENDED}`)
  let stop = () => {}
  return new Promise((resolve, reject) => {
    stop = watch(() => ended() && resolve())
    exited.then((code) =>
      ended()
        ? resolve()
        : reject(new Error(`the app exited (${code}) before it logged "${STARTUP_ENDED}"`))
    )
    if (ended()) resolve()
  }).finally(() => stop())
}

/** Calls `check` each time the main log or the app's output changes; returns the function that
 * stops it. On macOS a watch on the log's folder misses appends to the file, so the file itself
 * is watched, made empty first when the app has never logged. */
function watchOutput(run, logPath, check) {
  mkdirSync(dirname(logPath), { recursive: true })
  appendFileSync(logPath, '')
  const logWatcher = watch(logPath, check)
  const streams = [run.child.stdout, run.child.stderr]
  for (const stream of streams) stream.on('data', check)
  return () => {
    logWatcher.close()
    for (const stream of streams) stream.off('data', check)
  }
}

/** Why waiting for startup to end failed, one line each; empty once it ended. */
async function awaitStartupEnded(run, logPath, outputSoFar) {
  let hangTimer
  const hang = new Promise((_resolve, reject) => {
    const seconds = STARTUP_DEADLINE_MS / 1000
    const message = `the main process did not log "${STARTUP_ENDED}" within ${seconds} s`
    hangTimer = setTimeout(() => reject(new Error(message)), STARTUP_DEADLINE_MS)
  })
  const watchApp = (check) => watchOutput(run, logPath, check)
  const ended = startupEnded({ read: outputSoFar, watch: watchApp, exited: run.exited })
  return Promise.race([ended, hang])
    .then(
      () => [],
      (error) => [error.message]
    )
    .finally(() => clearTimeout(hangTimer))
}

/** The Electron main process under `rootPid` in a `ps -o pid=,ppid=,args=` table: the one
 * running `binary` that is not one of Chromium's helpers, which all carry --type=. */
export function electronMainPid(processTable, rootPid, binary) {
  const rows = processTable
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map(([, pid, parent, args]) => ({ pid: Number(pid), parent: Number(parent), args }))
  // Repeated until nothing joins: once pids wrap, a child can sort before its parent.
  const tree = new Set([rootPid])
  let size = 0
  while (size !== tree.size) {
    size = tree.size
    for (const row of rows) if (tree.has(row.parent)) tree.add(row.pid)
  }
  const main = rows.find(
    (row) => tree.has(row.pid) && row.args.startsWith(binary) && !row.args.includes('--type=')
  )
  return main?.pid
}

function electronBinary(executable) {
  if (executable) return executable
  const electron = join(REPO_ROOT, 'node_modules', 'electron')
  return join(electron, 'dist', readFileSync(join(electron, 'path.txt'), 'utf8').trim())
}

/** Asks Electron's main process to quit, as the OS does at logout, and waits for the
 * command to exit by itself: npm and electron-vite exit with Electron's code. */
async function quit(run, executable) {
  const table = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,args='], { encoding: 'utf8' })
  const pid = electronMainPid(table, run.child.pid, electronBinary(executable))
  if (pid) process.kill(pid, 'SIGTERM')
  let hangTimer
  const hang = new Promise((resolve) => (hangTimer = setTimeout(resolve, EXIT_DEADLINE_MS)))
  await Promise.race([run.exited, hang])
  clearTimeout(hangTimer)
  if (run.exitCode !== undefined) return run.exitCode
  process.kill(-run.child.pid, 'SIGKILL')
  return pid ? `still running 15s after SIGTERM to ${pid}` : 'no Electron main process found'
}

function appName() {
  const { productName, name } = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'))
  return productName ?? name
}

async function main([mode, executable]) {
  if (!['dev', 'preview', 'exec'].includes(mode) || (mode === 'exec') !== Boolean(executable)) {
    throw new Error('usage: smoke-start.mjs dev | preview | exec <executable>')
  }
  const userDataDirectory = mkdtempSync(join(tmpdir(), 'terminator-smoke-'))
  const home = mkdtempSync(join(tmpdir(), 'terminator-smoke-home-'))
  const logPath = mainLogPath({ appName: appName() })
  const logOffset = sizeOf(logPath)
  const extensionIds = bundledExtensionIds(join(REPO_ROOT, 'extensions'))
  const run = launch(startCommand({ mode, userDataDirectory, executable }), home)
  const outputSoFar = () => `${readFrom(logPath, logOffset)}\n${run.output}`

  const waitProblems = await awaitStartupEnded(run, logPath, outputSoFar)
  const exitedEarly = run.exitCode !== undefined
  const exitOnQuit = exitedEarly ? run.exitCode : await quit(run, executable)
  const exitedAfterEnd = exitedEarly && waitProblems.length === 0
  const problems = [
    ...waitProblems,
    ...(exitedAfterEnd ? [`the app exited by itself (${run.exitCode}) after startup ended`] : []),
    ...(exitedEarly || exitOnQuit === 0 ? [] : [`the app did not quit cleanly: ${exitOnQuit}`]),
    ...startupProblems(outputSoFar(), extensionIds),
  ]
  return { problems, extensionIds, mainLog: readFrom(logPath, logOffset) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { problems, extensionIds, mainLog } = await main(process.argv.slice(2))
  console.log(`\n--- main log ---\n${mainLog}`)
  if (problems.length > 0) {
    console.error(`\nSmoke start FAILED:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
    process.exit(1)
  }
  console.log(`\nSmoke start passed: App ready, ${extensionIds.join(', ')} activated, no errors.`)
}
