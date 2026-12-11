import { chmod, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runTextCommand } from '../../shell/command-runner.js'

const CA_DAYS = '3650'

export function caPaths(dir: string): { cert: string; key: string } {
  return { cert: join(dir, 'ca.crt'), key: join(dir, 'ca.key') }
}

/** Makes the gateway's certificate authority once, and returns the certificate's path. The
 * private key stays on the Mac in a file only its owner can read. */
export async function ensureCa(dir: string): Promise<string> {
  const { cert, key } = caPaths(dir)
  if (existsSync(cert) && existsSync(key)) return cert
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const result = await runTextCommand(
    {
      command: 'openssl',
      args: [
        ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', CA_DAYS],
        ...['-keyout', key, '-out', cert, '-subj', '/CN=Terminator egress CA'],
        ...['-addext', 'basicConstraints=critical,CA:TRUE'],
        ...['-addext', 'keyUsage=critical,keyCertSign,cRLSign'],
      ],
      cwd: dir,
      timeoutMs: 30_000,
    },
    process.env
  )
  if (result.exitCode !== 0) throw new Error(`openssl could not make the CA: ${result.stderr}`)
  await chmod(key, 0o600)
  return cert
}
