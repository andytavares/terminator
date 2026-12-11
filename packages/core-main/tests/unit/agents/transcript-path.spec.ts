import { describe, it, expect } from 'vitest'
import { transcriptPathFor } from '../../../src/agents/transcript-path'

describe('transcriptPathFor', () => {
  it('names the file Claude Code keeps for a session, with / and . replaced by -', () => {
    expect(transcriptPathFor('/code/my.repo', 'abc', '/home/ann')).toBe(
      '/home/ann/.claude/projects/-code-my-repo/abc.jsonl'
    )
  })

  it('replaces an underscore too, as in the macOS temp folder that holds every chat', () => {
    expect(transcriptPathFor('/var/folders/jp/ab_cd/T/x', 'abc', '/home/ann')).toBe(
      '/home/ann/.claude/projects/-var-folders-jp-ab-cd-T-x/abc.jsonl'
    )
  })
})
