export type TaskStatus =
  'open' | 'done' | 'migrated' | 'cancelled' | 'in-progress' | 'in-review' | 'blocked'

/** The statuses of a task that needs nothing more. */
export const FINISHED_STATUSES: TaskStatus[] = ['done', 'cancelled', 'migrated']

export type VaultView = 'daily' | 'inbox' | 'projects' | 'areas' | 'archive'

export type ArchiveTab = 'tasks' | 'projects' | 'areas'

/** Where the vault's view is told to go: a view, what it opens there, and the task to select. */
export interface VaultPlace {
  view: VaultView
  /** The day the daily view opens, `YYYY-MM-DD`; today when left out. */
  date?: string
  area?: string
  project?: string
  archiveTab?: ArchiveTab
  task?: IndexedTask
}

export type ProjectStatus = 'active' | 'someday' | 'done' | 'archived'

export interface Task {
  id: string
  filePath: string
  line: number
  status: TaskStatus
  text: string
  project?: string
  context?: string
  area?: string
  dueDate?: string
  completedDate?: string
  migratedTo?: string
  metadata: Record<string, string>
  terminatorLinks: string[]
  subtasks?: Task[]
}

export interface DailyLog {
  date: string
  filePath: string
  tasks: IndexedTask[]
  exists: boolean
}

export interface IndexedTask {
  id: string
  filePath: string
  line: number
  status: TaskStatus
  text: string
  project?: string
  context?: string
  area?: string
  dueDate?: string
  terminatorLinks: string[]
  subtasks?: IndexedTask[]
  blockedReason?: string
  blockedCheckInterval?: string
  // Recurrence fields — sourced from first-class SQL columns
  recurrenceRule?: string // e.g. 'daily' | 'weekly:1,3' | 'biweekly' | 'monthly'
  recurrenceTemplateId?: string // links spawned instance back to its template task
  recurrenceNotifyAt?: string // HH:MM override for notification time
  // End conditions — sourced from metadata (configuration, not runtime state)
  recurrenceEndType?: 'none' | 'on_date' | 'after_count'
  recurrenceEndDate?: string
  recurrenceEndCount?: number
  recurrenceCompletedCount?: number
  todaySince?: string
  /** When the task was captured, as an ISO instant. */
  createdAt?: string
}

export interface IndexedProject {
  id: string
  filePath: string
  name: string
  status: ProjectStatus
  deadline?: string
  area?: string
  isStale: boolean
  nextActionCount: number
  lastModified: string
  terminatorLinks: string[]
}
