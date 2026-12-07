import { spawn, type ChildProcess } from 'child_process'
import { StringDecoder } from 'string_decoder'

// Runs a command to completion as the leader of a process group of its own,
// so a timeout, and the app quitting (stopRunningCommands), stop it together
// with whatever it started. execShell (shell-executor.ts) is built on it.

export interface ShellExecInput {
  command: string
  args: string[]
  cwd: string
  timeoutMs?: number
  /** Most bytes kept per stream; past it the command is stopped. Node's default is 1 MiB. */
  maxBuffer?: number
  /** Added over the minimal environment every command gets. */
  env?: Record<string, string>
  encoding?: 'utf8' | 'buffer'
  /** Written to the command's stdin, which is then closed. */
  input?: string
  /** Each chunk of stdout and stderr as it arrives, in text mode. */
  onOutput?: (chunk: string) => void
  /** Stops the command's process group when it aborts, before or while it runs. */
  signal?: AbortSignal
}

export interface ShellExecOutput<Output extends string | Buffer = string> {
  exitCode: number
  stdout: Output
  stderr: Output
  timedOut: boolean
  exceededMaxBuffer: boolean
}

// Matches the exit status of timeout(1).
const TIMEOUT_EXIT_CODE = 124
const DEFAULT_TIMEOUT_MS = 10_000
// execFile's default, which this runner replaced:
// https://nodejs.org/api/child_process.html#child_processexecfilefile-args-options-callback
const DEFAULT_MAX_BUFFER = 1024 * 1024

/** Each command leads its own process group, so kill() with a negative pid stops what it started
 * too (https://nodejs.org/api/child_process.html#optionsdetached, kill(2)). Not on Windows, where
 * `detached` gives the command a console of its own instead. */
const OWN_PROCESS_GROUP = process.platform !== 'win32'

/** Commands started and not yet ended, for stopRunningCommands. */
const running = new Set<ChildProcess>()

/** How long a command has to end after SIGTERM before it and its group get SIGKILL: one that
 * ignores the request would otherwise hold up quitting for as long as it likes. */
const KILL_AFTER_MS = 2000

function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return
  try {
    process.kill(OWN_PROCESS_GROUP ? -child.pid : child.pid, signal)
  } catch {
    // Already gone.
  }
}

/** Settles once the process has ended. Not 'close': a helper it detached into another process
 * group keeps its output open after it exits, and no signal to the group reaches that helper. */
function exited(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise<void>((resolve) => child.once('exit', () => resolve()))
}

/** Asks the command to stop, kills it if it has not by KILL_AFTER_MS, and settles once it has exited. */
function stopGroup(child: ChildProcess): Promise<void> {
  const closed = exited(child)
  const kill = setTimeout(() => signalGroup(child, 'SIGKILL'), KILL_AFTER_MS)
  signalGroup(child, 'SIGTERM')
  return closed.finally(() => clearTimeout(kill))
}

/** Stops every command still running (git, gh, the login-shell probe, the metrics' ps), with
 * everything each one started, and settles once each has exited. The app calls it as it quits: on macOS /usr/bin/git is an xcrun
 * shim that can start xcodebuild, which outlived the app (run 38382115775). */
export async function stopRunningCommands(): Promise<void> {
  await Promise.all([...running].map(stopGroup))
}

interface CommandRun {
  child: ChildProcess
  stdout: Buffer[]
  stderr: Buffer[]
  timedOut: boolean
  cancelled: boolean
  exceededMaxBuffer: boolean
  /** Why the command could not start, when it could not. */
  failure?: string
}

/** Keeps each stream's output up to `maxBuffer` bytes; past it the command is stopped. */
function collectCommandOutput(run: CommandRun, input: ShellExecInput): void {
  const limit = input.maxBuffer ?? DEFAULT_MAX_BUFFER
  const collectStream = (stream: 'stdout' | 'stderr') => {
    const decoder = new StringDecoder('utf8')
    let bytes = 0
    return (chunk: Buffer): void => {
      if (input.onOutput) input.onOutput(decoder.write(chunk))
      bytes += chunk.length
      if (bytes <= limit) return void run[stream].push(chunk)
      // Once: every chunk past the limit would otherwise add another listener and kill timer.
      if (run.exceededMaxBuffer) return
      run.exceededMaxBuffer = true
      void stopGroup(run.child)
    }
  }
  run.child.stdout?.on('data', collectStream('stdout'))
  run.child.stderr?.on('data', collectStream('stderr'))
}

function startCommand(input: ShellExecInput, environment: NodeJS.ProcessEnv): CommandRun {
  const child = spawn(input.command, input.args, {
    cwd: input.cwd,
    shell: false,
    detached: OWN_PROCESS_GROUP,
    windowsHide: true,
    env: { ...environment, ...input.env },
  })
  const run: CommandRun = {
    child,
    stdout: [],
    stderr: [],
    timedOut: false,
    cancelled: false,
    exceededMaxBuffer: false,
  }
  running.add(child)
  collectCommandOutput(run, input)
  // A command that has exited, or never started, cannot take its input.
  child.stdin?.on('error', () => {})
  if (input.input !== undefined) child.stdin?.end(input.input)
  return run
}

function exitCodeOf(run: CommandRun, code: number | null): number {
  if (run.timedOut) return TIMEOUT_EXIT_CODE
  if (run.exceededMaxBuffer || run.failure !== undefined) return 1
  // No code means a signal ended the command.
  return code ?? 1
}

function toOutput(
  run: CommandRun,
  code: number | null,
  encoding: ShellExecInput['encoding']
): ShellExecOutput<string | Buffer> {
  const stdout = Buffer.concat(run.stdout)
  const said = Buffer.concat(run.stderr)
  // A command that never started has no stderr of its own; say why.
  const stderr = said.length === 0 && run.failure ? Buffer.from(run.failure) : said
  const text = encoding !== 'buffer'
  return {
    exitCode: exitCodeOf(run, code),
    stdout: text ? stdout.toString('utf8') : stdout,
    stderr: text ? stderr.toString('utf8') : stderr,
    timedOut: run.timedOut,
    exceededMaxBuffer: run.exceededMaxBuffer,
  }
}

function timeOut(run: CommandRun): void {
  run.timedOut = true
  void stopGroup(run.child)
}

function cancel(run: CommandRun): void {
  run.cancelled = true
  void stopGroup(run.child)
}

/** A command's output, and whether it ran to an answer of its own. */
interface Finish {
  output: ShellExecOutput<string | Buffer>
  /** True when `input.signal` stopped the command. */
  cancelled: boolean
  /** True when the command never started or a signal ended it: its exit code is then a stand-in
   * (1), not something it said. A timeout is `output.timedOut`, not this. */
  didNotRun: boolean
}

/** Resolves once the command has ended and its output has closed, or it could not start. */
function finished(run: CommandRun, input: ShellExecInput): Promise<Finish> {
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const timer = timeoutMs > 0 ? setTimeout(() => timeOut(run), timeoutMs) : undefined
  return new Promise((resolve) => {
    let settled = false
    const onAbort = (): void => cancel(run)
    const settle = (code: number | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      input.signal?.removeEventListener('abort', onAbort)
      running.delete(run.child)
      const endedBySignal = code === null && !run.timedOut && run.failure === undefined
      resolve({
        output: toOutput(run, code, input.encoding),
        cancelled: run.cancelled,
        didNotRun: run.failure !== undefined || endedBySignal,
      })
    }
    run.child.once('error', (error) => {
      run.failure = error.message
      settle(null)
    })
    run.child.once('close', settle)
    if (input.signal?.aborted) onAbort()
    else input.signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Runs a command and resolves with its result once it has ended, or could not start. */
export async function runProcess(
  input: ShellExecInput,
  environment: NodeJS.ProcessEnv
): Promise<ShellExecOutput<string | Buffer>> {
  return (await finished(startCommand(input, environment), input)).output
}

/** `runTextCommand`'s result, and whether the command ran to an answer of its own. Core only: the
 * extension API's `ShellExecOutput` does not carry it. */
export interface TextCommandResult extends ShellExecOutput {
  didNotRun: boolean
  /** The command's `signal` aborted and stopped it. */
  cancelled: boolean
}

/**
 * Runs a command in `environment` as given, and resolves with its output as text.
 */
export async function runTextCommand(
  input: Omit<ShellExecInput, 'encoding'>,
  environment: NodeJS.ProcessEnv
): Promise<TextCommandResult> {
  const { output, didNotRun, cancelled } = await finished(startCommand(input, environment), input)
  return {
    ...output,
    stdout: output.stdout.toString(),
    stderr: output.stderr.toString(),
    didNotRun,
    cancelled,
  }
}
