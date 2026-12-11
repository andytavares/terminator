import { safeStorage } from 'electron'

// Credentials on disk are encrypted by the OS keychain first. Tracker tokens and egress secrets
// both go through here.

export function encrypt(value: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    // Refusing is the only safe answer: the alternative is writing the credential to disk in
    // the clear because the keychain was locked.
    throw new Error('OS credential storage is unavailable — cannot store a credential safely')
  }
  return safeStorage.encryptString(value).toString('base64')
}

/** null when it was encrypted under a keychain we can no longer open: gone, not a crash. */
export function decrypt(encoded: string): string | null {
  try {
    return safeStorage.decryptString(Buffer.from(encoded, 'base64'))
  } catch {
    return null
  }
}
