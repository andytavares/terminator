/** Puts the caret in the tab's composer. */
export function focusComposer(tabId: string): void {
  const zone = `[data-context-drop=${JSON.stringify(tabId)}]`
  document.querySelector<HTMLTextAreaElement>(`${zone} .agent-composer__input`)?.focus()
}
