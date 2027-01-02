export type Row = Record<string, unknown>

const TASK_COLUMNS = ['id', 'place', 'status', 'dueDate', 'text']

/** The columns of a result that holds too much for a terminal; --json prints it whole. */
const TABLE_COLUMNS: Record<string, string[]> = {
  list_sessions: ['sessionId', 'kind', 'title', 'branch', 'state', 'isCaller', 'lastReply'],
  list_vault_tasks: TASK_COLUMNS,
  edit_vault_task: TASK_COLUMNS,
  move_vault_task: ['taskId', 'place'],
}
const CUT_CELL_CHARS = 60

/** The text to print for a tool's result: a table for a list of records, else indented JSON.
 * Most list tools wrap their rows in a one-field object, such as `{ workspaces: [...] }`. */
export function formatResult(text: string, options: { json: boolean; tool?: string }): string {
  if (options.json) return `${text}\n`
  const value = parsedOrUndefined(text)
  if (value === undefined) return `${text}\n`
  const rows = unwrapped(value)
  const columns = TABLE_COLUMNS[options.tool ?? '']
  if (columns && isRow(rows)) return rowsTable(cutRows([rows], columns))
  if (isRowList(rows)) return rowsTable(columns ? cutRows(rows, columns) : rows)
  const answer = options.tool === 'ask_session' ? sessionAnswer(value) : undefined
  return answer ?? `${JSON.stringify(value, null, 2)}\n`
}

function sessionAnswer(value: unknown): string | undefined {
  if (!isRow(value) || typeof value.answer !== 'string') return undefined
  return `State: ${String(value.state)}\n${value.answer}\n`
}

/** The records of a list tool's result; none when the result is not a list of records. */
export function resultRows(text: string): Row[] {
  const rows = unwrapped(parsedOrUndefined(text))
  return rows as Row[]
}

function parsedOrUndefined(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function unwrapped(value: unknown): unknown {
  return isRow(value) && Object.keys(value).length === 1 ? Object.values(value)[0] : value
}

function isRowList(value: unknown): value is Row[] {
  return Array.isArray(value) && value.length > 0 && value.every(isRow)
}

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isScalar(value: unknown): boolean {
  return typeof value !== 'object'
}

/** The rows with only `columns`, each text on one line and cut to fit. */
function cutRows(rows: Row[], columns: string[]): Row[] {
  return rows.map((row) =>
    Object.fromEntries(columns.map((column) => [column, cutCell(row[column])]))
  )
}

function cutCell(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const line = value.replace(/\s+/g, ' ')
  return line.length > CUT_CELL_CHARS ? `${line.slice(0, CUT_CELL_CHARS - 1)}…` : line
}

export function rowsTable(rows: Row[]): string {
  const columns = [
    ...new Set(rows.flatMap((row) => Object.keys(row).filter((key) => isScalar(row[key])))),
  ]
  const cells = rows.map((row) => columns.map((column) => cellText(row[column])))
  const widths = columns.map((column, index) =>
    Math.max(column.length, ...cells.map((line) => line[index].length))
  )
  const lines = [columns, ...cells].map((line) =>
    line
      .map((cell, index) => cell.padEnd(widths[index]))
      .join('  ')
      .trimEnd()
  )
  return `${lines.join('\n')}\n`
}

function cellText(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  return value === undefined || !isScalar(value) ? '' : String(value)
}
