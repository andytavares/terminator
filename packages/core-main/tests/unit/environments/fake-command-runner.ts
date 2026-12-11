import type { TextCommandResult } from '../../../src/shell/command-runner'
import type { HostCommand } from '../../../src/environments/runtime/support'

/** The commands a runtime sent, and the runner that answers them: no process starts. */
export interface FakeRunner {
  run: (command: HostCommand) => Promise<TextCommandResult>
  calls: HostCommand[]
}

/** `answer` returns only what differs from a command that succeeded and said nothing. */
export function fakeRunner(
  answer: (command: HostCommand) => Partial<TextCommandResult>
): FakeRunner {
  const calls: HostCommand[] = []
  const run = async (command: HostCommand): Promise<TextCommandResult> => {
    calls.push(command)
    return {
      exitCode: 0,
      stdout: '',
      stderr: '',
      timedOut: false,
      exceededMaxBuffer: false,
      didNotRun: false,
      cancelled: false,
      ...answer(command),
    }
  }
  return { run, calls }
}

/** A command's arguments as one line, to match on. */
export function lineOf(command: HostCommand): string {
  return [command.command, ...command.args].join(' ')
}
