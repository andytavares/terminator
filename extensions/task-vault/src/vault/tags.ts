export function toDisplayName(slug: string): string {
  return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

const TAG_PROJECT = /@(\S+)/g
const TAG_CONTEXT = /\+(\S+)/g
const TAG_AREA = /#(?!\d+(?!\S))(\S+)/g
const TAG_META = /\b([a-z][a-z0-9_-]*):([\S]+)/g
const TERMINATOR_LINK_RE =
  /terminator:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi

// The group makes split() keep each address, at the odd positions.
const WEB_ADDRESS = /(https?:\/\/\S+)/

export interface ExtractedTags {
  text: string
  project?: string
  context?: string
  area?: string
  dueDate?: string
  metadata: Record<string, string>
  terminatorLinks: string[]
}

/** The display name of a tag pattern's first match in `raw`, if any. */
function firstTag(pattern: RegExp, raw: string): string | undefined {
  pattern.lastIndex = 0
  const match = pattern.exec(raw)
  return match ? toDisplayName(match[1]) : undefined
}

/** Every terminator:<uuid> link in `raw`, lower-cased. */
function terminatorLinksIn(raw: string): string[] {
  const links: string[] = []
  TERMINATOR_LINK_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TERMINATOR_LINK_RE.exec(raw)) !== null) links.push(match[1].toLowerCase())
  return links
}

/** key:value pairs in `raw`: `due:` becomes the due date, `terminator:` is skipped. */
function metaTagsIn(raw: string): { dueDate?: string; metadata: Record<string, string> } {
  const metadata: Record<string, string> = {}
  let dueDate: string | undefined
  TAG_META.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TAG_META.exec(raw)) !== null) {
    const [, key, value] = match
    if (key === 'due') dueDate = value
    else if (key !== 'terminator') metadata[key] = value
  }
  return { dueDate, metadata }
}

function stripTags(raw: string): string {
  return raw
    .replace(/@\S+/g, '')
    .replace(/\+\S+/g, '')
    .replace(/#(?!\d+(?!\S))\S+/g, '')
    .replace(/\b[a-z][a-z0-9_-]*:[\S]+/g, '')
}

/** Reads the tags in `raw` and removes them from the text. A web address stays whole, and nothing
 * in it is a tag. */
export function extractTags(raw: string): ExtractedTags {
  const parts = raw.split(WEB_ADDRESS)
  const tagged = parts.filter((_, index) => index % 2 === 0).join(' ')
  const kept = parts.map((part, index) => (index % 2 === 0 ? stripTags(part) : part)).join('')
  return {
    text: kept.replace(/\s+/g, ' ').trim(),
    project: firstTag(TAG_PROJECT, tagged),
    context: firstTag(TAG_CONTEXT, tagged),
    area: firstTag(TAG_AREA, tagged),
    ...metaTagsIn(tagged),
    terminatorLinks: terminatorLinksIn(tagged),
  }
}
