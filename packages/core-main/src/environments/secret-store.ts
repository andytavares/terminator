import { readFile } from 'node:fs/promises'
import { writeJsonAtomic } from '@terminator/extension-sdk/node'

// The values behind egress secrets. A value is encrypted by the OS keychain before it is written,
// and only `resolve` hands one back: to the gateway, never to a window or an agent.

export interface SecretCrypto {
  encrypt(value: string): string
  /** null when the keychain can no longer open it. */
  decrypt(encoded: string): string | null
}

export interface SecretStore {
  set(workspaceId: string, name: string, value: string): Promise<void>
  delete(workspaceId: string, name: string): Promise<void>
  resolve(workspaceId: string, name: string): Promise<string | null>
  /** The names one workspace has a value for. */
  names(workspaceId: string): Promise<string[]>
}

/** Keyed by workspace, then name: a name alone would let two workspaces overwrite one value. */
type StoreFile = Record<string, Record<string, string>>

async function readStoreFile(file: string): Promise<StoreFile> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as StoreFile
  } catch {
    // Missing or unreadable: no secrets. Never a startup failure.
    return {}
  }
}

export function createSecretStore(file: string, crypto: SecretCrypto): SecretStore {
  // Each set rewrites the whole file, so two at once would overwrite each other.
  let queue: Promise<unknown> = Promise.resolve()
  const serialized = <T>(operation: () => Promise<T>): Promise<T> => {
    const run = queue.then(operation)
    queue = run.catch(() => undefined)
    return run
  }
  const rewrite = (workspaceId: string, change: (values: Record<string, string>) => void) =>
    serialized(async () => {
      const stored = await readStoreFile(file)
      const values = { ...stored[workspaceId] }
      change(values)
      await writeJsonAtomic(file, { ...stored, [workspaceId]: values })
    })
  return {
    set(workspaceId, name, value) {
      // Encrypts first: an unavailable keychain leaves the file untouched.
      const encoded = crypto.encrypt(value)
      return rewrite(workspaceId, (values) => void (values[name] = encoded))
    },
    delete: (workspaceId, name) => rewrite(workspaceId, (values) => void delete values[name]),
    resolve: (workspaceId, name) =>
      serialized(async () => {
        const encoded = (await readStoreFile(file))[workspaceId]?.[name]
        return encoded === undefined ? null : crypto.decrypt(encoded)
      }),
    names: (workspaceId) =>
      serialized(async () => Object.keys((await readStoreFile(file))[workspaceId] ?? {}).sort()),
  }
}
