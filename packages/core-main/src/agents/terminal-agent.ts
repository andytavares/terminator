import * as path from 'node:path'
import { runTextCommand } from '../shell/command-runner.js'

// Whether Claude Code reads what is written to a terminal now. A session record keeps its agent
// after Claude exits, and the shell would then run the text, so anything uncertain is a no.

const COMMAND_TIMEOUT_MS = 5000
const SECOND_MS = 1000

/** Runs a command and resolves with its stdout; rejects when it fails. @internal */
export type RunCommand = (command: string, args: string[]) => Promise<string>

interface Machine {
  run: RunCommand
  now: () => number
}

const thisMachine: Machine = {
  now: Date.now,
  async run(command, args) {
    const input = { command, args, cwd: '/', timeoutMs: COMMAND_TIMEOUT_MS }
    const result = await runTextCommand(input, process.env)
    if (result.exitCode !== 0) throw new Error(`${command} failed: ${result.stderr}`)
    return result.stdout
  },
}

interface ForegroundProcess {
  ageMs: number
  command: string
}

/** The age `ps` prints, `[[dd-]hh:]mm:ss`, in milliseconds. */
function ageMsOf(elapsed: string): number {
  const [clock, days = '0'] = elapsed.split('-').reverse()
  const seconds = clock.split(':').reduce((total, part) => total * 60 + Number(part), 0)
  return (Number(days) * 24 * 60 * 60 + seconds) * SECOND_MS
}

/** The leader of the process group that reads the terminal; a suspended or ended program is not it. */
function foregroundIn(processes: string): ForegroundProcess | null {
  for (const line of processes.split('\n')) {
    const [, pid, foregroundGroup, elapsed, command] =
      /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line) ?? []
    if (pid !== undefined && pid === foregroundGroup) return { ageMs: ageMsOf(elapsed), command }
  }
  return null
}

function isClaude(command: string): boolean {
  const [program, script = ''] = command.split(/\s+/).map((word) => path.basename(word))
  return program === 'claude' || (program === 'node' && script === 'claude')
}

/** Claude's screen reads keys one by one. `claude -p` leaves the terminal in line mode, and the
 * shell reads the text after it. */
async function readsKeys(tty: string, run: RunCommand): Promise<boolean> {
  const deviceFlag = process.platform === 'darwin' ? '-f' : '-F'
  const modes = await run('stty', [deviceFlag, `/dev/${tty}`, '-a'])
  return /(^|\s)-icanon(\s|;|$)/m.test(modes)
}

/** `pid` is the terminal's shell, and `reportedAt` when its Claude last reported a conversation. A
 * Claude started after that has not opened one yet, and can still ask whether to trust the folder. */
export async function claudeTakesInput(
  { pid, reportedAt }: { pid: number; reportedAt: string },
  { run, now }: Machine = thisMachine
): Promise<boolean> {
  try {
    const tty = (await run('ps', ['-o', 'tty=', '-p', String(pid)])).trim()
    const columns = ['-ww', '-o', 'pid=,tpgid=,etime=,args=']
    const foreground = foregroundIn(await run('ps', ['-t', tty, ...columns]))
    if (!foreground || !isClaude(foreground.command)) return false
    // `ps` drops the part of a second, so the process can be up to one second older.
    const startedAt = now() - foreground.ageMs - SECOND_MS
    return Date.parse(reportedAt) >= startedAt && (await readsKeys(tty, run))
  } catch {
    return false
  }
}
