import { describe, it, expect } from 'vitest'
import { claudeTakesInput, type RunCommand } from '../../../src/agents/terminal-agent'

const SHELL = 51965
const NOW = Date.parse('2027-01-01T12:00:00Z')
const AFTER_START = '2027-01-01T11:30:00.000Z'

const RAW = 'lflags: -icanon -isig -iexten -echo'
const COOKED = 'lflags: icanon isig iexten echo'

const CLAUDE_IN_FRONT = [
  '51965 52363    40:00 /bin/zsh -l',
  '52363 52363    34:40 claude',
  '52433 52363    34:39 /Applications/Terminator /data/mcp-relay.cjs /data/mcp.sock',
]

interface Machine {
  processes: string[]
  modes?: string
}

/** The machine as `ps` and `stty` report it. */
const machine =
  ({ processes, modes = RAW }: Machine): RunCommand =>
  async (command, args) => {
    if (command === 'stty') return modes
    return args.includes('-p') ? 'ttys001\n' : `${processes.join('\n')}\n`
  }

const takesInput = (state: Machine, reportedAt = AFTER_START) =>
  claudeTakesInput({ pid: SHELL, reportedAt }, { run: machine(state), now: () => NOW })

describe('claudeTakesInput', () => {
  it('is true while the claude that reported the conversation reads the terminal', async () => {
    expect(await takesInput({ processes: CLAUDE_IN_FRONT })).toBe(true)
  })

  it('finds a claude started by its full path, or as a script of node', async () => {
    const started = (command: string) => ({
      processes: [`52363 52363    34:40 ${command}`],
    })
    expect(await takesInput(started('/Users/me/.local/bin/claude --resume 1'))).toBe(true)
    expect(await takesInput(started('node /opt/homebrew/bin/claude'))).toBe(true)
  })

  it.each([
    ['claude has exited', ['51965 51965    40:00 /bin/zsh -l']],
    ['claude is suspended', ['51965 51965    40:00 /bin/zsh -l', '52363 51965    34:40 claude']],
    ['another program is in front', ['52400 52400    01:00 vim claude']],
    ['the processes cannot be read', []],
  ])('is false when %s', async (_case, processes) => {
    expect(await takesInput({ processes })).toBe(false)
  })
})

describe('claudeTakesInput for a claude that would not read the text', () => {
  it('is false for a claude that prints and exits: the shell would read the text', async () => {
    expect(await takesInput({ processes: CLAUDE_IN_FRONT, modes: COOKED })).toBe(false)
  })

  it('is false for a claude started after the last report, which may still ask for trust', async () => {
    expect(await takesInput({ processes: CLAUDE_IN_FRONT }, '2027-01-01T11:00:00.000Z')).toBe(false)
  })

  it('reads an age of days and hours', async () => {
    const processes = ['52363 52363 2-03:00:00 claude']
    expect(await takesInput({ processes }, '2026-12-30T09:00:05.000Z')).toBe(true)
    expect(await takesInput({ processes }, '2026-12-30T08:59:00.000Z')).toBe(false)
  })

  it('is false when a command fails', async () => {
    const run: RunCommand = async () => {
      throw new Error('ps failed')
    }
    const check = claudeTakesInput({ pid: SHELL, reportedAt: AFTER_START }, { run, now: () => NOW })
    expect(await check).toBe(false)
  })
})
