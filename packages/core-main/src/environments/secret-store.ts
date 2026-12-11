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
  set(name: string, value: string): Promise<void>
  resolve(name: string): Promise<string | null>
  names(): Promise<string[]>
}

type StoreFile = Record<string, string>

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
  return {
    // Encrypts first: an unavailable keychain leaves the file untouched.
    set: (name, value) =>
      serialized(async () => {
        const encoded = crypto.encrypt(value)
        await writeJsonAtomic(file, { ...(await readStoreFile(file)), [name]: encoded })
      }),
    resolve: (name) =>
      serialized(async () => {
        const encoded = (await readStoreFile(file))[name]
        return encoded === undefined ? null : crypto.decrypt(encoded)
      }),
    names: () => serialized(async () => Object.keys(await readStoreFile(file)).sort()),
  }
}
