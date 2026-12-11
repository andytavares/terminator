import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { makeTempDir } from '../../../../test-support/src/temp-dir'
import { createSecretStore, type SecretCrypto } from '../../../src/environments/secret-store'

// A reversible stand-in for the keychain, so the file can be checked for plain text.
const reverseCrypto: SecretCrypto = {
  encrypt: (value) => Buffer.from([...value].reverse().join('')).toString('base64'),
  decrypt: (encoded) => [...Buffer.from(encoded, 'base64').toString()].reverse().join(''),
}

const storeFile = (): string => join(makeTempDir('secrets-'), 'secrets.json')

describe('secret store', () => {
  it('resolves what it was given and lists only names', async () => {
    const store = createSecretStore(storeFile(), reverseCrypto)
    await store.set('ws-1', 'GITHUB_TOKEN', 'ghp_real_value')
    await store.set('ws-1', 'NPM_TOKEN', 'npm_real_value')
    expect(await store.resolve('ws-1', 'GITHUB_TOKEN')).toBe('ghp_real_value')
    expect(await store.names('ws-1')).toEqual(['GITHUB_TOKEN', 'NPM_TOKEN'])
  })

  it('answers null for a name with no value', async () => {
    expect(await createSecretStore(storeFile(), reverseCrypto).resolve('ws-1', 'NOPE')).toBeNull()
  })

  it('never writes the value to the file in plain text', async () => {
    const file = storeFile()
    await createSecretStore(file, reverseCrypto).set('ws-1', 'GITHUB_TOKEN', 'ghp_real_value')
    expect(await readFile(file, 'utf8')).not.toContain('ghp_real_value')
  })

  it('keeps every value when two are set at once', async () => {
    const store = createSecretStore(storeFile(), reverseCrypto)
    await Promise.all([store.set('ws-1', 'A_TOKEN', 'one'), store.set('ws-1', 'B_TOKEN', 'two')])
    expect(await store.names('ws-1')).toEqual(['A_TOKEN', 'B_TOKEN'])
  })

  it('treats a value it cannot decrypt as missing', async () => {
    const file = storeFile()
    await createSecretStore(file, reverseCrypto).set('ws-1', 'GITHUB_TOKEN', 'x')
    const locked = createSecretStore(file, { ...reverseCrypto, decrypt: () => null })
    expect(await locked.resolve('ws-1', 'GITHUB_TOKEN')).toBeNull()
  })
})

describe('secret store per workspace', () => {
  it('keeps one value per workspace for the same name', async () => {
    const store = createSecretStore(storeFile(), reverseCrypto)
    await store.set('ws-1', 'GITHUB_TOKEN', 'ghp_work')
    await store.set('ws-2', 'GITHUB_TOKEN', 'ghp_personal')
    expect(await store.resolve('ws-1', 'GITHUB_TOKEN')).toBe('ghp_work')
    expect(await store.resolve('ws-2', 'GITHUB_TOKEN')).toBe('ghp_personal')
    expect(await store.names('ws-3')).toEqual([])
  })

  it('deletes one workspace value and keeps the others', async () => {
    const file = storeFile()
    const store = createSecretStore(file, reverseCrypto)
    await store.set('ws-1', 'GITHUB_TOKEN', 'ghp_work')
    await store.set('ws-2', 'GITHUB_TOKEN', 'ghp_personal')
    await store.delete('ws-1', 'GITHUB_TOKEN')
    expect(await store.resolve('ws-1', 'GITHUB_TOKEN')).toBeNull()
    expect(await store.names('ws-2')).toEqual(['GITHUB_TOKEN'])
  })
})
