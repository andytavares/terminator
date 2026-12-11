// Downloads the iron-proxy binary the app ships (vendor/iron-proxy/iron-proxy), the egress gateway
// of an Environment. The archive is checked against the sha256 below, from the release's
// checksums.txt, so a changed release asset fails the package step instead of shipping.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const VERSION = '0.64.0'
const ARCHIVE_SHA256 = 'b9fa2fe8c62732ae84d2388801ba94e3d310e4c5474bd18e10f78c7540060d19'
const ARCHIVE = `iron-proxy_${VERSION}_darwin_arm64.tar.gz`
const URL = `https://github.com/paradigmxyz/iron-proxy/releases/download/v${VERSION}/${ARCHIVE}`

const target = resolve(import.meta.dirname, '..', 'vendor', 'iron-proxy')
const stamp = join(target, '.archive-sha256')

if (
  existsSync(join(target, 'iron-proxy')) &&
  existsSync(stamp) &&
  readFileSync(stamp, 'utf8') === ARCHIVE_SHA256
) {
  console.log(`iron-proxy ${VERSION} is already in ${target}`)
  process.exit(0)
}

const response = await fetch(URL)
if (!response.ok) throw new Error(`${URL}: ${response.status}`)
const archive = Buffer.from(await response.arrayBuffer())
const actual = createHash('sha256').update(archive).digest('hex')
if (actual !== ARCHIVE_SHA256) {
  throw new Error(`${ARCHIVE} has sha256 ${actual}, expected ${ARCHIVE_SHA256}`)
}

const work = mkdtempSync(join(tmpdir(), 'iron-proxy-'))
try {
  writeFileSync(join(work, ARCHIVE), archive)
  mkdirSync(target, { recursive: true })
  execFileSync('tar', ['-xzf', join(work, ARCHIVE), '-C', target, 'iron-proxy'])
  writeFileSync(stamp, ARCHIVE_SHA256)
} finally {
  rmSync(work, { recursive: true, force: true })
}
console.log(`iron-proxy ${VERSION} is in ${target}`)
