import { afterEach, describe, it, expect, vi } from 'vitest'
import { withClaudeMdMeta } from '../../../../src/agents/acp/claude-md-meta'

const never = () => false
const always = () => true

describe('withClaudeMdMeta', () => {
  it('leaves the caller meta as it is when the session has no additional folders', () => {
    const meta = { claudeCode: { options: { model: 'haiku' } } }
    expect(withClaudeMdMeta(meta, [], never)).toEqual(meta)
  })

  it('answers an empty meta when there is none and no additional folder', () => {
    expect(withClaudeMdMeta(undefined, [], never)).toEqual({})
  })
})

describe('the CLAUDE.md of additional folders', () => {
  it('loads the CLAUDE.md of additional folders and excludes none when all are workspaces', () => {
    expect(withClaudeMdMeta(undefined, ['/ws/a'], always)).toEqual({
      claudeCode: {
        options: { env: { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' } },
      },
    })
  })

  it('excludes the CLAUDE.md of the folders that are not workspaces', () => {
    const isWorkspace = (folder: string) => folder === '/ws/a'
    expect(withClaudeMdMeta(undefined, ['/ws/a', '/plain/b', '/plain/c'], isWorkspace)).toEqual({
      claudeCode: {
        options: {
          env: { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' },
          settings: { claudeMdExcludes: ['/plain/b/**', '/plain/c/**'] },
        },
      },
    })
  })
})

describe('the meta the caller gave', () => {
  it('keeps the env, settings and other options and meta of the caller', () => {
    const meta = {
      other: { keep: true },
      claudeCode: {
        extra: 1,
        options: {
          model: 'haiku',
          env: { TOKEN: 'x' },
          settings: { theme: 'dark', claudeMdExcludes: ['/mine/**'] },
        },
      },
    }
    expect(withClaudeMdMeta(meta, ['/plain/b'], never)).toEqual({
      other: { keep: true },
      claudeCode: {
        extra: 1,
        options: {
          model: 'haiku',
          env: { TOKEN: 'x', CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' },
          settings: { theme: 'dark', claudeMdExcludes: ['/mine/**', '/plain/b/**'] },
        },
      },
    })
  })
})

describe('the settings of the caller', () => {
  it('leaves settings that are a string as they are', () => {
    const meta = { claudeCode: { options: { settings: '/path/settings.json' } } }
    expect(withClaudeMdMeta(meta, ['/plain/b'], never)).toEqual({
      claudeCode: {
        options: {
          settings: '/path/settings.json',
          env: { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' },
        },
      },
    })
  })

  it('does not change the meta it was given', () => {
    const meta = { claudeCode: { options: { env: { TOKEN: 'x' } } } }
    withClaudeMdMeta(meta, ['/plain/b'], never)
    expect(meta).toEqual({ claudeCode: { options: { env: { TOKEN: 'x' } } } })
  })
})

describe('CLAUDE_MODEL_CONFIG, which the adapter reads only when it is given no settings', () => {
  afterEach(() => vi.unstubAllEnvs())
  const modelConfig = { modelOverrides: { opus: 'my-opus' }, availableModels: ['opus'] }
  const settingsOf = (meta?: Record<string, unknown>) =>
    withClaudeMdMeta(meta, ['/plain/b'], never).claudeCode

  it('goes along with the excludes, without the keys the adapter ignores', () => {
    vi.stubEnv('CLAUDE_MODEL_CONFIG', JSON.stringify({ ...modelConfig, other: 1 }))
    expect(settingsOf()).toHaveProperty('options.settings', {
      ...modelConfig,
      claudeMdExcludes: ['/plain/b/**'],
    })
  })

  it('gives way to the settings of the caller, as in the adapter', () => {
    vi.stubEnv('CLAUDE_MODEL_CONFIG', JSON.stringify(modelConfig))
    const meta = { claudeCode: { options: { settings: { theme: 'dark' } } } }
    expect(settingsOf(meta)).toHaveProperty('options.settings', {
      theme: 'dark',
      claudeMdExcludes: ['/plain/b/**'],
    })
  })
})
