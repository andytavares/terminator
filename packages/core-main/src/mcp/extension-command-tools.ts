import { z } from 'zod'
import type { CommandContext } from '@terminator/extension-sdk'
import type { CommandRunResult } from '../extensions/api.js'
import { toolMarks, type McpToolDef, type ToolProvider } from './tool-types.js'

// The tools that run an extension's command and answer what it returned (ADR 187).

const PLAIN_TOOL = 'run_extension_command'
export const DESTRUCTIVE_COMMAND_TOOL = 'run_destructive_extension_command'

const InputSchema = z.object({
  command: z.string().min(1),
  args: z.record(z.string(), z.unknown()).optional(),
})

export interface ExtensionCommandDeps {
  /** The command's label and mark, or null when no running extension registered it. */
  find: (key: string) => { label: string; destructive?: boolean } | null
  execute: (
    key: string,
    context: CommandContext,
    options: { args?: unknown }
  ) => Promise<CommandRunResult>
}

/** Refuses a command whose mark differs from the tool's, naming the tool that fits it. */
function checkMark(command: { label: string; destructive?: boolean }, viaDestructive: boolean) {
  if (command.destructive && !viaDestructive)
    throw new Error(
      `${command.label} closes or deletes something. Run it with ${DESTRUCTIVE_COMMAND_TOOL}.`
    )
  if (!command.destructive && viaDestructive)
    throw new Error(
      `${command.label} does not close or delete anything. Run it with ${PLAIN_TOOL}.`
    )
}

async function runCommand(deps: ExtensionCommandDeps, input: unknown, viaDestructive: boolean) {
  const parsed = InputSchema.safeParse(input)
  if (!parsed.success) throw new Error(z.prettifyError(parsed.error))
  const { command: key, args } = parsed.data
  const command = deps.find(key)
  if (!command)
    throw new Error(
      `No running extension has the command ${key}. list_extension_commands lists them.`
    )
  checkMark(command, viaDestructive)
  const context = { projectId: null, sessionId: null, repoRoot: null }
  const outcome = await deps.execute(key, context, { args })
  if (!outcome.ok) throw new Error(`${command.label} did not run: ${outcome.reason}`)
  return { ran: key, result: outcome.result }
}

export function extensionCommandTools(deps: ExtensionCommandDeps): ToolProvider {
  const inputSchema = z.toJSONSchema(InputSchema, { io: 'input' }) as Record<string, unknown>
  const tool = (name: string, description: string, destructive: boolean): McpToolDef => ({
    name,
    description,
    inputSchema,
    ...toolMarks({ destructive, readOnly: false }),
    call: (args) => runCommand(deps, args, destructive),
  })
  return {
    tools: () => [
      tool(
        PLAIN_TOOL,
        'Runs an extension command that does not close or delete anything, and answers what it returned.',
        false
      ),
      tool(
        DESTRUCTIVE_COMMAND_TOOL,
        'Runs an extension command that closes or deletes something.',
        true
      ),
    ],
  }
}
