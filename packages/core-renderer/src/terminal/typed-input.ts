// How text is written to a terminal so the program reading it takes it as typed.

/** `text` as one shell word: inside single quotes, with each embedded quote closed and escaped. */
export function singleQuoted(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`
}
