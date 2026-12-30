type Meta = Record<string, unknown>

const isRecord = (value: unknown): value is Meta =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const asRecord = (value: unknown): Meta => (isRecord(value) ? value : {})

/** The adapter's default settings. It drops them when it is given any, so ours have to carry them. */
function adapterSettings(): Meta {
  const { modelOverrides, availableModels } = asRecord(
    JSON.parse(process.env.CLAUDE_MODEL_CONFIG || '{}')
  )
  return {
    ...(modelOverrides === undefined ? {} : { modelOverrides }),
    ...(availableModels === undefined ? {} : { availableModels }),
  }
}

/** `settings` as the Claude adapter takes it: an object gets the excludes, a path is left alone. */
function settingsWith(settings: unknown, excludes: string[]): unknown {
  if (excludes.length === 0 || typeof settings === 'string') return settings
  const kept = settings === undefined ? adapterSettings() : asRecord(settings)
  const mine = Array.isArray(kept.claudeMdExcludes) ? kept.claudeMdExcludes : []
  return { ...kept, claudeMdExcludes: [...mine, ...excludes] }
}

/** The caller's agent meta, plus what makes Claude Code read the CLAUDE.md of the additional
 *  folders that are workspaces and not of a plain folder. Other agents ignore `claudeCode`. */
export function withClaudeMdMeta(
  agentMeta: Meta | undefined,
  additionalDirectories: string[],
  isWorkspace: (folder: string) => boolean
): Meta {
  const meta = agentMeta ?? {}
  if (additionalDirectories.length === 0) return meta
  const claudeCode = asRecord(meta.claudeCode)
  const options = asRecord(claudeCode.options)
  const excludes = additionalDirectories
    .filter((folder) => !isWorkspace(folder))
    .map((folder) => `${folder}/**`)
  const settings = settingsWith(options.settings, excludes)
  return {
    ...meta,
    claudeCode: {
      ...claudeCode,
      options: {
        ...options,
        env: { ...asRecord(options.env), CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' },
        ...(settings === undefined ? {} : { settings }),
      },
    },
  }
}

/** `meta`, plus what makes the Claude adapter forward when Claude Code starts and stops working. */
export function withWorkingState(meta: Meta): Meta {
  const emitRawSDKMessages = [{ type: 'system', subtype: 'session_state_changed' }]
  return { ...meta, claudeCode: { ...asRecord(meta.claudeCode), emitRawSDKMessages } }
}
