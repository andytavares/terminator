import { it, expect, beforeEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { makeTempDir } from '../../../../test-support/src/temp-dir'
import { readTranscriptUsage, forgetTranscriptCache } from '../../../src/agents/transcript-usage'

const FIXTURE = path.resolve(
  __dirname,
  '../../../../test-support/fixtures/transcripts/sample-transcript.jsonl'
)

let dir: string
beforeEach(() => {
  dir = makeTempDir('usage-')
  forgetTranscriptCache()
})

function copyFixture(): string {
  const target = path.join(dir, 't.jsonl')
  fs.copyFileSync(FIXTURE, target)
  return target
}

function assistantLine(id: string | undefined, text: string, output: number): string {
  return (
    JSON.stringify({
      type: 'assistant',
      timestamp: '2026-10-07T00:00:00.000Z',
      message: {
        id,
        model: 'claude-sonnet-5',
        content: [{ type: 'text', text }],
        usage: { input_tokens: 1, output_tokens: output },
      },
    }) + '\n'
  )
}

it('sums tokens per model and counts a repeated message id once', async () => {
  const usage = await readTranscriptUsage(copyFixture())
  expect(usage.byModel['claude-opus-5-5-20261001']).toEqual({
    input: 10,
    output: 100,
    cacheCreation: 1000,
    cacheRead: 2000,
  })
  expect(usage.byModel['claude-haiku-5-5'].output).toBe(50)
  expect(usage.byModel['mystery-model-1'].input).toBe(7)
})

it('returns the first user prompt, skipping tool results, and the assistant texts in order', async () => {
  const usage = await readTranscriptUsage(copyFixture())
  expect(usage.firstUserPrompt).toBe(
    'Please add a retry to the upload client so flaky networks stop failing the build.'
  )
  expect(usage.lastAssistantTexts).toEqual([
    'I will start with the upload client.',
    'The retry is in and the tests pass.',
    'Done.',
  ])
  expect(usage.firstTimestamp).toBe('2026-10-06T10:00:00.000Z')
  expect(usage.lastTimestamp).toBe('2026-10-06T10:00:11.000Z')
})

it('trims the prompt to 200 characters and each text to 600, keeping the last five', async () => {
  const file = path.join(dir, 'long.jsonl')
  const prompt = JSON.stringify({ type: 'user', message: { content: 'p'.repeat(300) } }) + '\n'
  const texts = Array.from({ length: 7 }, (_, i) => assistantLine(`m${i}`, `${i}`.repeat(700), 1))
  fs.writeFileSync(file, prompt + texts.join(''))
  const usage = await readTranscriptUsage(file)
  expect(usage.firstUserPrompt).toHaveLength(200)
  expect(usage.lastAssistantTexts).toHaveLength(5)
  expect(usage.lastAssistantTexts[0]).toBe('2'.repeat(600))
})

it('reads only the appended tail when the file grew, without double counting', async () => {
  const file = copyFixture()
  const before = await readTranscriptUsage(file)
  fs.appendFileSync(file, assistantLine('msg_new', 'More work.', 40))
  const after = await readTranscriptUsage(file)
  expect(after.byModel['claude-sonnet-5'].output).toBe(40)
  expect(after.byModel['claude-haiku-5-5']).toEqual(before.byModel['claude-haiku-5-5'])
  expect(after.lastAssistantTexts.at(-1)).toBe('More work.')
})

it('gives overlapping reads of a grown file the totals of one read', async () => {
  const file = copyFixture()
  await readTranscriptUsage(file)
  fs.appendFileSync(file, assistantLine(undefined, 'No id on this one.', 40))
  const [first, second] = await Promise.all([readTranscriptUsage(file), readTranscriptUsage(file)])
  expect(first.byModel['claude-sonnet-5'].output).toBe(40)
  expect(second.byModel['claude-sonnet-5'].output).toBe(40)
  expect(second.lastAssistantTexts.filter((t) => t === 'No id on this one.')).toHaveLength(1)
})

it('does not read an unchanged file again', async () => {
  const file = copyFixture()
  const first = await readTranscriptUsage(file)
  expect(await readTranscriptUsage(file)).toBe(first)
})

it('starts over when the file shrank', async () => {
  const file = copyFixture()
  await readTranscriptUsage(file)
  fs.writeFileSync(file, assistantLine('only', 'Fresh.', 9))
  const usage = await readTranscriptUsage(file)
  expect(Object.keys(usage.byModel)).toEqual(['claude-sonnet-5'])
  expect(usage.firstUserPrompt).toBeNull()
})

it('waits for a line still being written and ignores lines that are not JSON', async () => {
  const file = path.join(dir, 'partial.jsonl')
  const line = assistantLine('m1', 'Hello.', 5)
  fs.writeFileSync(file, 'not json\n' + line.slice(0, 40))
  expect((await readTranscriptUsage(file)).byModel).toEqual({})
  fs.appendFileSync(file, line.slice(40))
  expect((await readTranscriptUsage(file)).byModel['claude-sonnet-5'].output).toBe(5)
})

it('rejects when the file is missing', async () => {
  await expect(readTranscriptUsage(path.join(dir, 'gone.jsonl'))).rejects.toThrow()
})

const PAGE_URL = 'https://claude.ai/artifact/YJeSCmFWK1GJC8X9ZXUpVf'
const PR_URL = 'https://github.com/andytavares/terminator/pull/479'

function toolUseLine(id: string, name: string, input: Record<string, unknown>): string {
  const content = [{ type: 'tool_use', id, name, input }]
  return JSON.stringify({ type: 'assistant', message: { id: `msg-${id}`, content } }) + '\n'
}

function toolResultLine(id: string, content: unknown): string {
  const blocks = [{ type: 'tool_result', tool_use_id: id, content }]
  return JSON.stringify({ type: 'user', message: { content: blocks } }) + '\n'
}

function transcriptOf(...lines: string[]): string {
  const file = path.join(dir, 'outputs.jsonl')
  fs.writeFileSync(file, lines.join(''))
  return file
}

it('reads a page an Artifact call published, named after its file', async () => {
  const file = transcriptOf(
    toolUseLine('t1', 'Artifact', { file_path: '/tmp/work/release-plan.html' }),
    toolResultLine('t1', `Published /tmp/work/release-plan.html at ${PAGE_URL} (Version 1)`)
  )
  expect((await readTranscriptUsage(file)).outputs).toEqual([
    { kind: 'page', label: 'release-plan', url: PAGE_URL },
  ])
})

it('names a published index page after its folder, reading a result of text parts', async () => {
  const file = transcriptOf(
    toolUseLine('t1', 'Artifact', {}),
    toolResultLine('t1', [
      { type: 'text', text: 'Uploading 1 file.' },
      { type: 'text', text: `Published /tmp/work/onboarding/index.html at ${PAGE_URL}.` },
    ])
  )
  expect((await readTranscriptUsage(file)).outputs).toEqual([
    { kind: 'page', label: 'onboarding', url: PAGE_URL },
  ])
})

it.each(['publish_files', 'publish_version', 'edit_version'])(
  'reads a page the artifacts server published with %s, named by its title',
  async (tool) => {
    const published = { slug: 'e4d398d8', title: 'Release plan', url: PAGE_URL, version: '1' }
    const file = transcriptOf(
      toolUseLine('t1', `mcp__claude-artifacts__${tool}`, {}),
      toolResultLine('t1', [
        { type: 'text', text: JSON.stringify(published) },
        { type: 'text', text: "Once this session's watch on this artifact connects, it wakes." },
      ])
    )
    expect((await readTranscriptUsage(file)).outputs).toEqual([
      { kind: 'page', label: 'Release plan', url: PAGE_URL },
    ])
  }
)

it('records nothing when the artifacts server refused the publish', async () => {
  const file = transcriptOf(
    toolUseLine('t1', 'mcp__claude-artifacts__publish_version', {}),
    toolResultLine('t1', [{ type: 'text', text: 'Conflict: the live version is 1796959517-fe21' }])
  )
  expect((await readTranscriptUsage(file)).outputs).toEqual([])
})

it('reads a pull request that gh pr create opened, named after its repository', async () => {
  const file = transcriptOf(
    toolUseLine('t1', 'Bash', {
      command: 'git push -u origin HEAD && gh pr create --draft --fill',
    }),
    toolResultLine('t1', `Creating draft pull request\n${PR_URL}\n`)
  )
  expect((await readTranscriptUsage(file)).outputs).toEqual([
    { kind: 'pull-request', label: 'terminator#479', url: PR_URL },
  ])
})

it('ignores a pull request link that another command printed', async () => {
  const file = transcriptOf(
    toolUseLine('t1', 'Bash', { command: 'gh pr view --json url' }),
    toolResultLine('t1', `{"url":"${PR_URL}"}`),
    toolUseLine('t2', 'Read', { file_path: '/tmp/notes.md' }),
    toolResultLine('t2', `Published /tmp/notes.md at ${PAGE_URL}`)
  )
  expect((await readTranscriptUsage(file)).outputs).toEqual([])
})

it('keeps each link once, in the order it was first made', async () => {
  const file = transcriptOf(
    toolUseLine('t1', 'Artifact', {}),
    toolResultLine('t1', `Published /tmp/work/release-plan.html at ${PAGE_URL}`),
    toolUseLine('t2', 'Bash', { command: 'gh pr create --fill' }),
    toolResultLine('t2', PR_URL),
    toolUseLine('t3', 'Artifact', {}),
    toolResultLine('t3', `Published /tmp/work/release-plan-v2.html at ${PAGE_URL}`)
  )
  expect((await readTranscriptUsage(file)).outputs.map((output) => output.label)).toEqual([
    'release-plan',
    'terminator#479',
  ])
})

it('pairs a tool result appended after an earlier read with the call that read saw', async () => {
  const file = transcriptOf(toolUseLine('t1', 'Bash', { command: 'gh pr create --fill' }))
  expect((await readTranscriptUsage(file)).outputs).toEqual([])
  fs.appendFileSync(file, toolResultLine('t1', PR_URL))
  expect((await readTranscriptUsage(file)).outputs).toEqual([
    { kind: 'pull-request', label: 'terminator#479', url: PR_URL },
  ])
})

it('keeps the last reply whole, with its time', async () => {
  const reply = 'The backfill is done. '.repeat(100).trim()
  const file = transcriptOf(assistantLine('m1', 'Starting.', 1), assistantLine('m2', reply, 1))
  expect((await readTranscriptUsage(file)).lastReply).toEqual({
    text: reply,
    at: '2026-10-07T00:00:00.000Z',
  })
})
