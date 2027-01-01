import { z } from 'zod'
import type { CommandContext } from '@terminator/extension-sdk'
import type { AgentToolCommand, CommandRunResult } from '../extensions/api.js'
import { logger } from '../logger.js'
import { toolMarks, type McpToolDef, type ToolProvider } from './tool-types.js'

// The tools that run an extension's command and answer what it returned (ADR 187), and one tool
// for each command its extension declared as an agent tool.

const PLAIN_TOOL = 'run_extension_command'
export const DESTRUCTIVE_COMMAND_TOOL = 'run_destructive_extension_command'

const InputSchema = z.object({
  command: z.string().min(1),
  args: z.record(z.string(), z.unknown()).optional(),
})

export interface ExtensionCommandDeps {
  /** The command's label and mark, or null when no running extension registered it. */
  find: (key: string) => { label: string; destructive?: boolean } | null
  /** The running commands that are tools of their own, and when that list changes. */
  declared: () => AgentToolCommand[]
  onDeclaredChange: (listener: () => void) => () => void
  execute: (
    key: string,
    context: CommandContext,
    options: { args?: unknown }
  ) => Promise<CommandRunResult>
  /** The providers of core's own tools, whose names no command can take. */
  core: ToolProvider[]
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

async function resultOf(
  deps: ExtensionCommandDeps,
  { key, label }: { key: string; label: string },
  args: unknown
): Promise<unknown> {
  const context = { projectId: null, sessionId: null, repoRoot: null }
  const outcome = await deps.execute(key, context, { args })
  if (!outcome.ok) throw new Error(`${label} did not run: ${outcome.reason}`)
  return outcome.result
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
  return { ran: key, result: await resultOf(deps, { key, label: command.label }, args) }
}

function declaredTool(deps: ExtensionCommandDeps, command: AgentToolCommand): McpToolDef {
  const { agentTool, destructive = false, inputSchema } = command
  return {
    name: agentTool.name,
    description: agentTool.description,
    inputSchema,
    ...toolMarks({ destructive, readOnly: agentTool.readOnly ?? false }),
    call: (args) => resultOf(deps, command, args),
  }
}

/** Lists the declared tools whose name neither core nor an earlier command has. */
function declaredToolLister(deps: ExtensionCommandDeps) {
  const reported = new Set<string>()
  const reportTaken = (command: string, tool: string) => {
    if (reported.has(command)) return
    reported.add(command)
    logger.warn('MCP tool name is taken', { command, tool })
  }
  return (ownTools: McpToolDef[]): McpToolDef[] => {
    const coreTools = deps.core.flatMap((provider) => provider.tools())
    const taken = new Set([...coreTools, ...ownTools].map((tool) => tool.name))
    return deps.declared().flatMap((command) => {
      const { name } = command.agentTool
      if (taken.has(name)) {
        reportTaken(command.key, name)
        return []
      }
      taken.add(name)
      return [declaredTool(deps, command)]
    })
  }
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
  const ownTools = [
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
  ]
  const declaredTools = declaredToolLister(deps)
  return {
    tools: () => [...ownTools, ...declaredTools(ownTools)],
    onChange: deps.onDeclaredChange,
  }
}
