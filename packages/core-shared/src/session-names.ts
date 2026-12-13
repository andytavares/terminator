// Short names for sessions, from the first prompt sent to them.

/** Where a suggested name came from: a pull request or issue title read with gh, a page title, or the prompt alone. */
export interface SessionNameSource {
  kind: 'gh' | 'page' | 'prompt'
  title?: string
  url?: string
}

export interface SessionNameSuggestion {
  name: string
  source: SessionNameSource
}

const MAX_NAME_LENGTH = 32
const MAX_NAME_WORDS = 3
const PASTED_CONTENT = /<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content\b[^>]*>/g
const LINK = /https?:\/\/[^\s<>"'()]+/i
const GITHUB_ITEM = /^https?:\/\/(?:www\.)?github\.com\/[^/]+\/[^/]+\/(pull|issues)\/(\d+)/i
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'-]*/gu
const FILLER = new Set([
  'can',
  'you',
  'please',
  'look',
  'at',
  'the',
  'a',
  'an',
  'i',
  'we',
  'help',
  'me',
  'to',
  'could',
  'would',
  'should',
  'just',
  'hey',
])

/** The prompt without the blocks Claude Code puts pasted text in. */
function withoutPastedContent(prompt: string): string {
  return prompt.replace(PASTED_CONTENT, ' ')
}

/** The first link in the prompt, when it has one. */
export function firstLink(prompt: string): string | null {
  return LINK.exec(withoutPastedContent(prompt))?.[0] ?? null
}

/** The kind and number of a github.com pull request or issue link. */
export function githubItemOf(link: string): { kind: 'pr' | 'issue'; number: string } | null {
  const match = GITHUB_ITEM.exec(link)
  if (match === null) return null
  return { kind: match[1].toLowerCase() === 'pull' ? 'pr' : 'issue', number: match[2] }
}

function nameOfLink(link: string): string | null {
  const item = githubItemOf(link)
  if (item !== null) return `${item.kind === 'pr' ? 'PR' : 'Issue'} #${item.number}`
  try {
    return new URL(link).hostname.replace(/^www\./, '').slice(0, MAX_NAME_LENGTH)
  } catch {
    return null
  }
}

/** As many of `words` as fit in the name's length, joined. */
function fitWords(words: string[]): string {
  let name = ''
  for (const word of words) {
    const next = name === '' ? word : `${name} ${word}`
    if (next.length > MAX_NAME_LENGTH) break
    name = next
  }
  return name
}

function nameOfWords(text: string): string {
  const meaningful = (text.match(WORD) ?? []).filter((word) => !FILLER.has(word.toLowerCase()))
  const name = fitWords(meaningful.slice(0, MAX_NAME_WORDS))
  return name === '' ? 'Chat' : name[0].toUpperCase() + name.slice(1)
}

/** A 2-3 word name from the prompt alone: a link's short form, else its first words that carry meaning. */
export function quickName(prompt: string): string {
  const text = withoutPastedContent(prompt)
  const link = firstLink(text)
  const fromLink = link === null ? null : nameOfLink(link)
  return fromLink ?? nameOfWords(text.replace(LINK, ' '))
}

/** The model's reply as a name: 1 to 3 words, at most 32 characters, or null when it is not one. */
export function isGoodName(reply: string): string | null {
  const name = reply
    .trim()
    .replace(/^[`'"]+|[`'".]+$/g, '')
    .trim()
  const words = name.split(/\s+/).filter((word) => word !== '')
  if (words.length < 1 || words.length > MAX_NAME_WORDS || name.length > MAX_NAME_LENGTH)
    return null
  return words.join(' ')
}
