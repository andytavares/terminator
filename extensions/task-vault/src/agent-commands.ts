import type { z } from 'zod'
import type { CommandContribution, Disposable, ExtensionAPI } from '@terminator/extension-sdk'
import {
  AddArgs,
  addTask,
  EditArgs,
  editTask,
  getTask,
  ListArgs,
  listTasks,
  MoveArgs,
  moveTask,
  TaskArgs,
} from './agent-tasks.js'
import { taskExists } from './ipc/vault-shared.js'
import { cancelTask, completeTask, deleteTaskRow, reopenTask } from './ipc/vault-task-state.js'

// Commands an agent runs through the Terminator MCP server or termctl (ADR 187).

type TaskCommand<S> = CommandContribution & { args: S }

/** Registers a command on one task, which refuses an unknown id in plain words. */
function registerOnTask<S extends typeof TaskArgs>(
  { commands, db }: ExtensionAPI,
  command: TaskCommand<S>,
  run: (args: z.infer<S>) => Promise<unknown>
): Disposable {
  return commands.register(command, async (_context, args) => {
    const { taskId } = args!
    if (!(await taskExists(db, taskId))) throw new Error(`No Vault task has the id "${taskId}".`)
    return run(args!)
  })
}

const LIST = {
  id: 'task-vault:list-tasks',
  label: 'List tasks',
  args: ListArgs,
  agentTool: {
    name: 'list_vault_tasks',
    description:
      "Lists the tasks in Vault, the person's own to-do list: unfinished ones, unless you ask for others.",
    readOnly: true,
  },
}

const ADD = {
  id: 'task-vault:add-task',
  label: 'Add a task',
  args: AddArgs,
  agentTool: {
    name: 'create_vault_task',
    description: "Adds a task to Vault, the person's own to-do list: today or the inbox.",
  },
}

const GET = {
  id: 'task-vault:get-task',
  label: 'Get a task',
  args: TaskArgs,
  agentTool: {
    name: 'get_vault_task',
    description: 'Gets one Vault task with its description, notes and subtasks.',
    readOnly: true,
  },
}

const EDIT = {
  id: 'task-vault:edit-task',
  label: 'Edit a task',
  args: EditArgs,
  agentTool: {
    name: 'edit_vault_task',
    description: 'Changes only the fields you pass on a Vault task; null clears one.',
  },
}

const MOVE = {
  id: 'task-vault:move-task',
  label: 'Move a task',
  args: MoveArgs,
  agentTool: {
    name: 'move_vault_task',
    description:
      'Moves a Vault task and its subtasks to the inbox, today or someday. It keeps its id and status.',
  },
}

const COMPLETE = {
  id: 'task-vault:complete-task',
  label: 'Complete a task',
  args: TaskArgs,
  agentTool: { name: 'complete_vault_task', description: 'Marks a Vault task done.' },
}

const REOPEN = {
  id: 'task-vault:reopen-task',
  label: 'Reopen a task',
  args: TaskArgs,
  agentTool: {
    name: 'reopen_vault_task',
    description: 'Opens a done or cancelled Vault task again, where it was.',
  },
}

const CANCEL = {
  id: 'task-vault:cancel-task',
  label: 'Cancel a task',
  args: TaskArgs,
  agentTool: {
    name: 'cancel_vault_task',
    description: 'Cancels a Vault task and keeps it in the archive.',
  },
}

const DELETE = {
  id: 'task-vault:delete-task',
  label: 'Delete a task',
  args: TaskArgs,
  destructive: true,
  agentTool: {
    name: 'delete_vault_task',
    description: 'Deletes a Vault task and its subtasks for good.',
  },
}

export function registerAgentCommands(api: ExtensionAPI): Disposable[] {
  const { commands, db } = api
  const context = { api, db }
  return [
    commands.register(LIST, (_context, args) => listTasks(db, args!)),
    commands.register(ADD, (_context, args) => addTask(db, args!)),
    registerOnTask(api, GET, (args) => getTask(db, args)),
    registerOnTask(api, EDIT, (args) => editTask(db, args)),
    registerOnTask(api, MOVE, (args) => moveTask(db, args)),
    registerOnTask(api, COMPLETE, (args) => completeTask(context, args)),
    registerOnTask(api, REOPEN, (args) => reopenTask(context, args)),
    registerOnTask(api, CANCEL, (args) => cancelTask(context, args)),
    registerOnTask(api, DELETE, (args) => deleteTaskRow(context, args)),
  ]
}
