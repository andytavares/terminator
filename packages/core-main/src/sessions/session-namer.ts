import * as os from 'node:os'
import { net } from 'electron'
import {
  firstLink,
  githubItemOf,
  isGoodName,
  quickName,
  type SessionNameSource,
  type SessionNameSuggestion,
} from '../../../core-shared/src/session-names.js'
import { runTextCommand } from '../shell/command-runner.js'
import { loginShellPathReady } from '../shell/login-shell-path.js'

// Names a session in 2-3 words from its first prompt: Claude (haiku) summarises the prompt and the
// title of a page it links to; anything that fails gives the quick name (session-names.ts).

const LINK_TIMEOUT_MS = 5000
const SUMMARY_TIMEOUT_MS = 20_000
const PAGE_READ_LIMIT = 256 * 1024
const PROMPT_LIMIT = 2000
const UNUSABLE_TITLE = /\b(sign in|log in|login|404|not found)\b/i

/** One command for the namer to run: gh or claude. */
export interface NamerCommand {
  command: string
  args: string[]
  timeoutMs: number
  unsetEnv?: string[]
}

/** @internal Specs pass fakes; nothing is spawned or fetched. */
export interface SessionNamerDeps {
  run: (command: NamerCommand) => Promise<{ exitCode: number; stdout: string }>
  fetch: (url: string, init: { signal: AbortSignal; credentials: 'omit' }) => Promise<Response>
}

// gh and claude are found on the login-shell PATH: a Dock launch has only /usr/bin:/bin.
// The env is copied only after that PATH is in place. Empty input closes stdin, which
// `claude -p` would otherwise wait on.
const defaultDeps: SessionNamerDeps = {
  run: async ({ unsetEnv = [], ...shape }) => {
    await loginShellPathReady()
    const env = { ...process.env }
    for (const name of unsetEnv) delete env[name]
    const result = await runTextCommand({ ...shape, cwd: os.homedir(), input: '' }, env)
    return { exitCode: result.didNotRun ? 127 : result.exitCode, stdout: result.stdout }
  },
  fetch: (url, init) => net.fetch(url, init),
}

async function githubTitle(link: string, deps: SessionNamerDeps): Promise<string | null> {
  const item = githubItemOf(link)
  if (item === null) return null
  const args = [item.kind, 'view', link, '--json', 'title', '-q', '.title']
  const result = await deps
    .run({ command: 'gh', args, timeoutMs: LINK_TIMEOUT_MS })
    .catch(() => null)
  const title = result?.exitCode === 0 ? result.stdout.trim() : ''
  return title === '' ? null : title
}

/** The first PAGE_READ_LIMIT bytes of the body, as text. */
async function readHead(response: Response): Promise<string> {
  const reader = response.body?.getReader()
  if (reader === undefined) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < PAGE_READ_LIMIT) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.byteLength
  }
  void reader.cancel().catch(() => undefined)
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, PAGE_READ_LIMIT))
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
    if (body[0] !== '#') return NAMED_ENTITIES[body.toLowerCase()] ?? entity
    const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : Number(body.slice(1))
    return Number.isFinite(code) ? String.fromCodePoint(code) : entity
  })
}

/** og:title, else <title>, decoded; null for none, or a sign-in or error page's. */
export function titleOfPage(html: string): string | null {
  const ogTag = /<meta\b[^>]*property=["']og:title["'][^>]*>/i.exec(html)?.[0]
  const ogTitle = ogTag && /\bcontent=(["'])([\s\S]*?)\1/i.exec(ogTag)?.[2]
  const raw = ogTitle || /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || ''
  const title = decodeEntities(raw).replace(/\s+/g, ' ').trim()
  return title === '' || UNUSABLE_TITLE.test(title) ? null : title
}

async function pageTitle(link: string, deps: SessionNamerDeps): Promise<string | null> {
  try {
    const response = await deps.fetch(link, {
      signal: AbortSignal.timeout(LINK_TIMEOUT_MS),
      credentials: 'omit',
    })
    return response.status >= 400 ? null : titleOfPage(await readHead(response))
  } catch {
    return null
  }
}

/** The linked pull request's, issue's or page's title, and where it was read. */
async function linkTitle(link: string, deps: SessionNamerDeps): Promise<SessionNameSource | null> {
  const fromGithub = await githubTitle(link, deps)
  if (fromGithub !== null) return { kind: 'gh', title: fromGithub, url: link }
  const fromPage = await pageTitle(link, deps)
  return fromPage === null ? null : { kind: 'page', title: fromPage, url: link }
}

function summaryInstruction(prompt: string, title: string | undefined): string {
  const lines = [
    'Name this coding session in 2 or 3 words, sentence case, no punctuation. Reply with the name only.',
    '',
    `Prompt: ${prompt.slice(0, PROMPT_LIMIT)}`,
  ]
  if (title !== undefined) lines.push(`Page title: ${title}`)
  return lines.join('\n')
}

// Without TERMINATOR_SESSION_ID the hook writes no report, so this run never shows as a session.
async function nameFromClaude(
  prompt: string,
  title: string | undefined,
  deps: SessionNamerDeps
): Promise<string | null> {
  const args = [
    '-p',
    '--model',
    'haiku',
    '--no-session-persistence',
    summaryInstruction(prompt, title),
  ]
  const result = await deps
    .run({
      command: 'claude',
      args,
      timeoutMs: SUMMARY_TIMEOUT_MS,
      unsetEnv: ['TERMINATOR_SESSION_ID'],
    })
    .catch(() => null)
  return result?.exitCode === 0 ? isGoodName(result.stdout) : null
}

/** A 2-3 word name for a session from its first prompt, and what it was made from. */
export async function nameSession(
  prompt: string,
  deps: SessionNamerDeps = defaultDeps
): Promise<SessionNameSuggestion> {
  const link = firstLink(prompt)
  const linked = link === null ? null : await linkTitle(link, deps)
  const name = await nameFromClaude(prompt, linked?.title, deps)
  if (name === null) return { name: quickName(prompt), source: { kind: 'prompt' } }
  return { name, source: linked ?? { kind: 'prompt' } }
}
