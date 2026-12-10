// The SDK's helpers that import nothing, so a renderer can use them without loading zod.

export { HOME_MEASURES, REVEAL_SESSION_COMMAND, SEND_TO_AGENT_ACTION } from './home-contract'

/** `word` when `count` is one, else its plural (`word` + "s" unless `many` is given). */
export function plural(count: number, word: string, many = `${word}s`): string {
  return count === 1 ? word : many
}

const TICKET_KEY = /\b([A-Z][A-Z0-9]+-\d+)\b/i

/** The ticket key in `text` ("tav-20-pr-overview" gives "TAV-20"), or null. */
export function parseTicketKey(text: string): string | null {
  const match = TICKET_KEY.exec(text)
  return match ? match[1].toUpperCase() : null
}
