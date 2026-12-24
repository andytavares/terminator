type Meta = Record<string, unknown>

const isRecord = (value: unknown): value is Meta =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const asRecord = (value: unknown): Meta => (isRecord(value) ? value : {})

/** `settings` as the Claude adapter takes it: an object gets the excludes, a path is left alone. */
function settingsWith(settings: unknown, excludes: string[]): unknown {
  if (excludes.length === 0 || typeof settings === 'string') return settings
  const kept = asRecord(settings)
  const mine = Array.isArray(kept.claudeMdExcludes) ? kept.claudeMdExcludes : []
  return { ...kept, claudeMdExcludes: [...mine, ...excludes] }
}

/**
 * The caller's agent meta, plus what makes Claude Code read the CLAUDE.md of the additional
 * folders that are workspaces and not of a plain folder. Other agents ignore `claudeCode`.
 */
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
