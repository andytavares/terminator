import { MAX_EMBEDDED_CHARS, type FileContext } from './attached-context'
import { useAttachedContextStore } from '../../stores/attached-context.store'

// A UTF-8 character takes at most 4 bytes, so a larger file cannot fit under the cap.
const MAX_EMBEDDED_BYTES = MAX_EMBEDDED_CHARS * 4

/** The file's text when it can go whole: UTF-8, no NUL, within the cap. Else null.
 * A folder dropped from Finder is a File whose read fails, so it comes back null too. */
async function embeddableText(file: File): Promise<string | null> {
  if (file.size > MAX_EMBEDDED_BYTES) return null
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    return text.includes('\0') || text.length > MAX_EMBEDDED_CHARS ? null : text
  } catch {
    return null
  }
}

/** What `file` sends: its text when it fits, else its path; the problem text when it has no path. */
export async function fileContextOf(file: File): Promise<FileContext | string> {
  const { name, type, size } = file
  const text = await embeddableText(file)
  if (text !== null) return { name, type, size, source: { kind: 'text', text } }
  const path = pathOf(file)
  if (typeof path === 'string') return { name, type, size, source: { kind: 'path', path } }
  return path.remote
    ? `${name} can't be sent from this device. Drop it on the Mac.`
    : `${name} isn't a file on disk, so the agent can't read it. Save it as a file, then attach that.`
}

/** The file's path on the Mac; the remote client has no getFilePath, and a pasted picture has no path. */
function pathOf(file: File): string | { remote: boolean } {
  const getFilePath = window.electronAPI.getFilePath
  if (getFilePath === undefined) return { remote: true }
  const path = getFilePath(file)
  return path === '' ? { remote: false } : path
}

/** Attaches each file that can be sent to `tabId`; returns the first problem text, or null. */
export async function attachFiles(tabId: string, files: File[]): Promise<string | null> {
  const resolved = await Promise.all(files.map(fileContextOf))
  const attachable = resolved.filter((result): result is FileContext => typeof result !== 'string')
  if (attachable.length > 0) useAttachedContextStore.getState().addFiles(tabId, attachable)
  return resolved.find((result): result is string => typeof result === 'string') ?? null
}
