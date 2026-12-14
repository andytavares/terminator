const LINE_MARKERS = /^\s*(?:#{1,6}\s+|>\s?|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/
const INLINE_MARKERS: [RegExp, string][] = [
  [/!?\[([^\]]*)\]\([^)]*\)/g, '$1'],
  [/(\*\*|__|~~|`)/g, ''],
  [/(^|\W)[*_](?=\S)|(?<=\S)[*_](?=\W|$)/g, '$1'],
]

/** Markdown as the words a reader sees: markers dropped, lines joined by spaces. */
export function plainMarkdown(text: string): string {
  const lines = text.split('\n').map((line) => line.replace(LINE_MARKERS, ''))
  let plain = lines.join(' ')
  for (const [marker, kept] of INLINE_MARKERS) plain = plain.replace(marker, kept)
  return plain.replace(/\s+/g, ' ').trim()
}

/** The first paragraph of prose after the headings and code blocks, as plain text cut to 120
 *  characters: the list shows one line of it. */
export function notePreview(body: string): string {
  const withoutCodeOrHeadings = body
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/^#{1,6}\s.*$/gm, '\n')
  const prose = withoutCodeOrHeadings.split(/\n\s*\n/).find((block) => block.trim())
  return prose ? plainMarkdown(prose).slice(0, 120) : ''
}
