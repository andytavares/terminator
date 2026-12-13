import { z } from 'zod'
import { defaultGlobalSettings } from '../settings-defaults'
import { EnvironmentsSettingsSchema, WorkspaceEnvironmentsSchema } from './environment.schema'

/** System follows the OS colour scheme; dark and light stay fixed. */
const ThemeSchema = z.enum(['system', 'dark', 'light'])
export type Theme = z.infer<typeof ThemeSchema>
const NotificationTargetSchema = z.enum(['system', 'center', 'toast'])
const CustomActionKindSchema = z.enum(['shell', 'prompt'])
const CustomActionTargetSchema = z.enum(['focused', 'new-tab', 'agent'])

const CustomActionSchema = z.object({
  id: z.string(),
  label: z.string(),
  mnemonic: z.string().max(1).optional(),
  kind: CustomActionKindSchema,
  target: CustomActionTargetSchema,
  body: z.string().min(1),
})

const QuickActionsSettingsSchema = z
  .object({
    pins: z.array(z.string()).default([]),
    usage: z
      .array(z.object({ id: z.string(), count: z.number(), lastUsedAt: z.number() }))
      .default([]),
    directUse: z.array(z.object({ id: z.string(), count: z.number() })).default([]),
    custom: z.array(CustomActionSchema).default([]),
  })
  .default({ pins: [], usage: [], directUse: [], custom: [] })

const CustomAgentSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  command: z.string().min(1),
  args: z.array(z.string()),
})

/** Agents the app starts over the Agent Client Protocol; `claude` is built in. */
const AgentsSettingsSchema = z
  .object({
    default: z.string().min(1).default('claude'),
    custom: z.array(CustomAgentSchema).default([]),
  })
  .default({ default: 'claude', custom: [] })

/** Classic is the Desk as it was; Tasks is the queue above the task list. */
const HomeLayoutSchema = z.enum(['classic', 'tasks'])
export type HomeLayout = z.infer<typeof HomeLayoutSchema>

/** Tree is the repo → branch list; Inbox is the flat list of work threads (ADR 148). */
const SidebarModeSchema = z.enum(['tree', 'inbox'])
export type SidebarMode = z.infer<typeof SidebarModeSchema>

export const GlobalSettingsSchema = z.object({
  appearance: z.object({
    theme: ThemeSchema,
  }),
  terminal: z.object({
    scrollbackLimit: z.number().int().min(1000).max(100000),
    defaultShell: z.string().min(1),
    promptForName: z.boolean().default(false),
  }),
  git: z.object({
    worktreeBaseDir: z.string(),
    branchExcludePatterns: z.array(z.string()).default([]),
  }),
  ui: z
    .object({
      hasSeenWelcome: z.boolean(),
      showMetricsBar: z.boolean().optional(),
      /** Home lists all work itself, so the project tree stays out of its way; ⌘B shows it. */
      hideSidebarOnHome: z.boolean().default(true),
      /** A session is named from its first prompt (session-names.ts, sessions/session-namer.ts). */
      nameSessionsFromPrompt: z.boolean().default(true),
      showUsageTab: z.boolean().default(true),
      homeLayout: HomeLayoutSchema.default('tasks'),
      sidebarMode: SidebarModeSchema.default('tree'),
      /**
       * Which editor "Open in editor" launches, by id. Empty means detect —
       * the common case, and why this is not a required choice buried in
       * settings before the feature works at all.
       */
      editor: z.string().default(''),
    })
    .default({
      hasSeenWelcome: false,
      editor: '',
      hideSidebarOnHome: true,
      nameSessionsFromPrompt: true,
      showUsageTab: true,
      homeLayout: 'tasks',
      sidebarMode: 'tree',
    }),
  // Bounded 1 minute to 30 days so "zero" or "a year" is a validation failure
  // rather than a view that shows everything or nothing.
  sidebar: z
    .object({
      staleAfterMs: z
        .number()
        .int()
        .min(60_000)
        .max(30 * 24 * 60 * 60 * 1000)
        .default(2 * 60 * 60 * 1000),
    })
    .default({ staleAfterMs: 2 * 60 * 60 * 1000 }),
  // A closed session stays on Home only on a row still shown (ADR 159); its record stays this long so it can be resumed.
  sessions: z
    .object({
      deleteClosedAfterHours: z.number().int().min(1).max(720).default(24),
    })
    .default({ deleteClosedAfterHours: 24 }),
  // Core's own notification kinds only (e.g. 'terminalBell') — never keyed by
  // extension id. Each extension's own notification settings live entirely in
  // its own per-extension settings (registered via api.settings.register),
  // not here, so core never needs to know which extensions exist.
  notifications: z
    .object({
      defaultTargets: z.array(NotificationTargetSchema).default(['system', 'center', 'toast']),
      overrides: z.record(z.string(), z.array(NotificationTargetSchema)).default({}),
    })
    .default({ defaultTargets: ['system', 'center', 'toast'], overrides: {} }),
  quickActions: QuickActionsSettingsSchema,
  agents: AgentsSettingsSchema,
  environments: EnvironmentsSettingsSchema,
})

export const WorkspaceSettingsSchema = z.object({
  workspaceId: z.string().uuid(),
  overrides: z
    .object({
      appearance: z
        .object({
          theme: ThemeSchema,
        })
        .optional(),
      terminal: z
        .object({
          scrollbackLimit: z.number().int().min(1000).max(100000).optional(),
          defaultShell: z.string().min(1).optional(),
        })
        .optional(),
      git: z
        .object({
          worktreeBaseDir: z.string().optional(),
          branchExcludePatterns: z.array(z.string()).optional(),
        })
        .optional(),
      quickActions: z
        .object({
          custom: z.array(CustomActionSchema),
        })
        .strict()
        .optional(),
    })
    .optional()
    .default({}),
  extensions: z.record(z.string(), z.record(z.string(), z.unknown())).default({}),
  environments: WorkspaceEnvironmentsSchema.optional(),
})

export const DEFAULT_GLOBAL_SETTINGS = defaultGlobalSettings(process.env.SHELL || '/bin/zsh')

export type GlobalSettings = z.infer<typeof GlobalSettingsSchema>
export type WorkspaceSettings = z.infer<typeof WorkspaceSettingsSchema>
export type QuickActionsSettings = GlobalSettings['quickActions']
export type AgentsSettings = GlobalSettings['agents']
export type CustomAction = z.infer<typeof CustomActionSchema>
export type CustomActionKind = z.infer<typeof CustomActionKindSchema>
export type CustomActionTarget = z.infer<typeof CustomActionTargetSchema>
export type ActionUsage = QuickActionsSettings['usage'][number]
export type DirectUse = QuickActionsSettings['directUse'][number]
