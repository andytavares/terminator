/** `text` wrapped as a bracketed paste and followed by Enter, so the program reading the terminal
 * takes it as typed and a leading digit is not a menu pick. */
export function pastedLine(text: string): string {
  return `\x1b[200~${text}\x1b[201~\r`
}
