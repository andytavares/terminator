import type { ExtensionDB } from '@terminator/extension-sdk'

export interface TableShape {
  table: string
  /** The CREATE TABLE IF NOT EXISTS statement. */
  schema: string
  /** TEXT columns added after the table first shipped, so an older database lacks them. */
  addedColumns: string[]
}

/** Creates the table, then adds any later column an older database is missing. */
export async function createTableWithColumns(db: ExtensionDB, shape: TableShape): Promise<void> {
  await db.exec(shape.schema)
  const info = await db.query<{ name: string }>(`PRAGMA table_info(${shape.table})`)
  const have = info.map((column) => column.name)
  for (const column of shape.addedColumns)
    if (!have.includes(column))
      await db.exec(`ALTER TABLE ${shape.table} ADD COLUMN ${column} TEXT`)
}
