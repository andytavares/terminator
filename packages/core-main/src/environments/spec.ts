import { access, readFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { parse, printParseErrorCode, type ParseError } from 'jsonc-parser'
import { EnvSpecSchema, type EnvSpec } from '../../../core-shared/src/schemas/environment.schema.js'

const SOURCE = '.devcontainer/devcontainer.json'
const DEVCONTAINER_DIR = '.devcontainer'

interface DevcontainerBuild {
  dockerfile?: string
  context?: string
  args?: Record<string, unknown>
}

interface Devcontainer {
  image?: string
  build?: DevcontainerBuild
  forwardPorts?: unknown[]
  postCreateCommand?: unknown
  containerEnv?: Record<string, string>
  workspaceFolder?: string
  mounts?: unknown[]
}

/** Whether the worktree describes an environment, without reading or checking the file. */
export const hasEnvironmentSpec = (worktree: string): Promise<boolean> =>
  access(join(worktree, SOURCE)).then(
    () => true,
    () => false
  )

async function readText(worktree: string): Promise<string | null> {
  try {
    return await readFile(join(worktree, SOURCE), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

function parseJsonc(text: string): Devcontainer {
  const errors: ParseError[] = []
  const parsed = parse(text, errors, { allowTrailingComma: true }) as Devcontainer | undefined
  if (errors.length > 0 || typeof parsed !== 'object' || parsed === null) {
    const why = errors.map((error) => printParseErrorCode(error.error)).join(', ')
    throw new Error(`${SOURCE} is not valid JSON${why ? `: ${why}` : ''}.`)
  }
  return parsed
}

/** The build, with its paths made relative to the worktree instead of to `.devcontainer`. */
function buildOf(build: DevcontainerBuild | undefined): EnvSpec['build'] {
  if (!build?.dockerfile) return null
  const args = Object.entries(build.args ?? {}).map(([key, value]) => [key, String(value)])
  return {
    dockerfile: posix.join(DEVCONTAINER_DIR, build.dockerfile),
    context: posix.join(DEVCONTAINER_DIR, build.context ?? '.'),
    args: Object.fromEntries(args),
  }
}

function commandOf(command: unknown): string | null {
  if (typeof command === 'string') return command
  return Array.isArray(command) ? command.join(' ') : null
}

/** A mount as devcontainer.json writes it: "source=x,target=y,type=volume" or an object. */
function mountFields(mount: unknown): Record<string, unknown> {
  if (typeof mount !== 'string')
    return typeof mount === 'object' && mount !== null ? { ...mount } : {}
  return Object.fromEntries(mount.split(',').map((pair) => pair.split('=', 2) as [string, string]))
}

function volumeOf(mount: unknown): { name: unknown; target: unknown } {
  const fields = mountFields(mount)
  if (fields.type !== 'volume') {
    throw new Error(`${SOURCE}: only volume mounts are supported (type=volume).`)
  }
  return { name: fields.source, target: fields.target }
}

function toEnvSpec(file: Devcontainer): unknown {
  return {
    source: SOURCE,
    image: file.image ?? null,
    build: buildOf(file.build),
    forwardPorts: (file.forwardPorts ?? []).filter((port) => typeof port === 'number'),
    postCreateCommand: commandOf(file.postCreateCommand),
    containerEnv: file.containerEnv ?? {},
    workspaceFolder: file.workspaceFolder,
    volumes: (file.mounts ?? []).map(volumeOf),
  }
}

/** The environment a worktree's `.devcontainer/devcontainer.json` describes; null when it has none. */
export async function readEnvSpec(worktree: string): Promise<EnvSpec | null> {
  const text = await readText(worktree)
  if (text === null) return null
  const spec = EnvSpecSchema.safeParse(toEnvSpec(parseJsonc(text)))
  if (!spec.success) {
    const issues = spec.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    throw new Error(`${SOURCE} is not usable: ${issues.join('; ')}.`)
  }
  if (spec.data.image === null && spec.data.build === null) {
    throw new Error(`${SOURCE} needs an "image" or a "build" with a "dockerfile".`)
  }
  return spec.data
}
