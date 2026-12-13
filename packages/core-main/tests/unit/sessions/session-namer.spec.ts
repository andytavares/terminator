import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NamerCommand, SessionNamerDeps } from '../../../src/sessions/session-namer'

vi.mock('electron', () => ({ net: {} }))

const PR_LINK = 'https://github.com/andytavares/terminator/pull/490'
const PR_PROMPT = `review ${PR_LINK} please`
const BLOG_LINK = 'https://blog.example.org/posts/tabs'

type Answer = { exitCode: number; stdout: string }

let commands: NamerCommand[]
let fetched: string[]

/** A runner that answers gh and claude as told, and records every command. */
function fakeDeps(answers: {
  gh?: Answer
  claude?: Answer | Error
  page?: { status: number; html: string }
}): SessionNamerDeps {
  return {
    run: async (command) => {
      commands.push(command)
      const answer = command.command === 'gh' ? answers.gh : answers.claude
      if (answer instanceof Error) throw answer
      return answer ?? { exitCode: 1, stdout: '' }
    },
    fetch: async (url) => {
      fetched.push(url)
      const page = answers.page ?? { status: 404, html: '' }
      return new Response(page.html, { status: page.status })
    },
  }
}

const claudeCommand = () => commands.find((command) => command.command === 'claude')!

async function load() {
  return import('../../../src/sessions/session-namer')
}

beforeEach(() => {
  commands = []
  fetched = []
  vi.stubEnv('TERMINATOR_SESSION_ID', 'terminal-7')
})

describe('nameSession, a github pull request link', () => {
  it('reads the title with gh first, and that title wins over the page', async () => {
    const { nameSession } = await load()
    const deps = fakeDeps({
      gh: { exitCode: 0, stdout: 'Centre the research output\n' },
      claude: { exitCode: 0, stdout: 'Research output layout' },
      page: { status: 200, html: '<title>Pull request page</title>' },
    })
    const named = await nameSession(PR_PROMPT, deps)
    expect(commands[0]).toMatchObject({
      command: 'gh',
      args: ['pr', 'view', PR_LINK, '--json', 'title', '-q', '.title'],
      timeoutMs: 5000,
    })
    expect(fetched).toEqual([])
    expect(named).toEqual({
      name: 'Research output layout',
      source: { kind: 'gh', title: 'Centre the research output', url: PR_LINK },
    })
    expect(claudeCommand().args.at(-1)).toContain('Centre the research output')
  })
})

describe('nameSession, a github pull request link gh cannot read', () => {
  it('falls back to the page when gh fails', async () => {
    const { nameSession } = await load()
    const deps = fakeDeps({
      gh: { exitCode: 1, stdout: '' },
      claude: { exitCode: 0, stdout: 'Research output layout' },
      page: { status: 200, html: '<title>Centre the research output by andytavares</title>' },
    })
    const named = await nameSession(PR_PROMPT, deps)
    expect(fetched).toEqual([PR_LINK])
    expect(named.source).toEqual({
      kind: 'page',
      title: 'Centre the research output by andytavares',
      url: PR_LINK,
    })
  })
})

describe('nameSession, a page title', () => {
  it('takes og:title over <title>, with its entities decoded', async () => {
    const { nameSession } = await load()
    const html =
      '<html><head><title>Blog | Example</title><meta content="Tabs &amp; panes, explained" property="og:title"></head></html>'
    const deps = fakeDeps({
      claude: { exitCode: 0, stdout: 'Tabs and panes' },
      page: { status: 200, html },
    })
    const named = await nameSession(`summarise ${BLOG_LINK}`, deps)
    expect(named.source).toEqual({ kind: 'page', title: 'Tabs & panes, explained', url: BLOG_LINK })
  })

  it.each([
    ['a 404 status', { status: 404, html: '<title>Tabs explained</title>' }],
    ['a sign-in page', { status: 200, html: '<title>Sign in to Example</title>' }],
  ])('gives no title for %s', async (_label, page) => {
    const { nameSession } = await load()
    const deps = fakeDeps({ claude: { exitCode: 0, stdout: 'Tabs blog post' }, page })
    const named = await nameSession(`summarise ${BLOG_LINK}`, deps)
    expect(named).toEqual({ name: 'Tabs blog post', source: { kind: 'prompt' } })
    expect(claudeCommand().args.at(-1)).not.toContain('Page title')
  })
})

describe('nameSession, the claude summary', () => {
  it('runs claude with haiku, no session persistence and no TERMINATOR_SESSION_ID', async () => {
    const { nameSession } = await load()
    await nameSession(
      'fix the flaky login test',
      fakeDeps({ claude: { exitCode: 0, stdout: 'Login test' } })
    )
    const command = claudeCommand()
    expect(command.args.slice(0, 4)).toEqual(['-p', '--model', 'haiku', '--no-session-persistence'])
    expect(command.args.at(-1)).toContain('fix the flaky login test')
    expect(command.timeoutMs).toBe(20_000)
    expect(command.env).not.toHaveProperty('TERMINATOR_SESSION_ID')
  })
})

describe('nameSession, a claude reply it cannot use', () => {
  it('refuses a reply that is not a name and returns the quick name', async () => {
    const { nameSession } = await load()
    const deps = fakeDeps({
      claude: { exitCode: 0, stdout: 'Here is a name for your coding session: Login test' },
    })
    expect(await nameSession('fix the flaky login test', deps)).toEqual({
      name: 'Fix flaky login',
      source: { kind: 'prompt' },
    })
  })

  it.each([
    ['exits non-zero', { exitCode: 127, stdout: '' }],
    ['throws', new Error('spawn claude ENOENT')],
  ])('returns the quick name when claude %s', async (_label, claude) => {
    const { nameSession } = await load()
    expect(await nameSession(PR_PROMPT, fakeDeps({ claude }))).toEqual({
      name: 'PR #490',
      source: { kind: 'prompt' },
    })
  })
})
