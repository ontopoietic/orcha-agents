import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { removeServerRuntime, SERVER_RUNTIME_FILE, writeServerRuntime, type ServerRuntime } from '../server-runtime.ts'

let dir: string
let file: string
const runtime: ServerRuntime = { host: '127.0.0.1', port: 53412, pid: 4711, startedAt: 1700000000000, fallback: 'port-in-use' }

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-runtime-'))
  file = join(dir, SERVER_RUNTIME_FILE)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('server-runtime.json', () => {
  it('holds the real address and nothing else, a token least of all', () => {
    writeServerRuntime({ ...runtime, token: 'secret' } as ServerRuntime, dir)
    expect(JSON.parse(readFileSync(file, 'utf-8'))).toEqual(runtime)
    expect(readdirSync(dir)).toEqual([SERVER_RUNTIME_FILE])
  })

  it.skipIf(process.platform === 'win32')('is private, also when it replaces a readable file', () => {
    writeFileSync(file, '{}')
    chmodSync(file, 0o644)
    writeServerRuntime(runtime, dir)
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })

  it('is removed, and removing it twice is fine', () => {
    writeServerRuntime(runtime, dir)
    removeServerRuntime({}, dir)
    removeServerRuntime({}, dir)
    expect(existsSync(file)).toBe(false)
  })

  it('stays when a newer process has written it', () => {
    writeServerRuntime(runtime, dir)
    removeServerRuntime({ onlyPid: 1 }, dir)
    expect(existsSync(file)).toBe(true)
    removeServerRuntime({ onlyPid: runtime.pid }, dir)
    expect(existsSync(file)).toBe(false)
  })
})
