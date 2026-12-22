import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createServer, type AddressInfo, type Server } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { isLoopbackPortFree, ServerStart, writeServerModeLog } from '../server-mode'

const TOKEN = '0123456789abcdef'
const start = (host: string, port: number, tokenValid = true) => {
  const seen: string[] = []
  return { seen, start: new ServerStart({ host, port, token: TOKEN }, tokenValid, f => seen.push(`${f.reason}/${f.mode}`)) }
}

async function holdPort<T>(run: (port: number) => Promise<T>): Promise<T> {
  const holder: Server = createServer()
  await new Promise<void>(resolve => holder.listen(0, '127.0.0.1', resolve))
  try {
    return await run((holder.address() as AddressInfo).port)
  } finally {
    await new Promise(resolve => holder.close(resolve))
  }
}

describe('ServerStart', () => {
  it('uses the configured target when nothing is wrong', async () => {
    const { start: s, seen } = start('127.0.0.1', 9100)
    expect(await s.firstTarget()).toBe(s.requested)
    expect(s.fallback).toBeNull()
    expect(seen).toEqual([])
  })

  it('moves loopback to a free port once, with the saved token', () => {
    const { start: s, seen } = start('127.0.0.1', 9100)
    expect(s.next('EADDRINUSE')).toEqual({ host: '127.0.0.1', port: 0, token: TOKEN })
    expect(s.next('EADDRINUSE')).toBeNull()
    expect(seen).toEqual(['port-in-use/loopback'])
  })

  it('runs for the app only, with another token, when the network port is in use', () => {
    const target = start('0.0.0.0', 9100).start.next('EADDRINUSE')!
    expect(target).toMatchObject({ host: '127.0.0.1', port: 0 })
    expect(target.token).not.toBe(TOKEN)
  })

  it('notices a program on 127.0.0.1 that a network bind would not collide with', async () => {
    await holdPort(async (port) => {
      expect(await isLoopbackPortFree(port)).toBe(false)
      const { start: s, seen } = start('0.0.0.0', port)
      expect(await s.firstTarget()).toMatchObject({ host: '127.0.0.1', port: 0 })
      expect(seen).toEqual(['port-in-use/internal'])
    })
  })

  it('never tries an invalid token', async () => {
    const { start: s, seen } = start('127.0.0.1', 9100, false)
    const target = await s.firstTarget()
    expect(target).toMatchObject({ host: '127.0.0.1', port: 0 })
    expect(target.token).not.toBe(TOKEN)
    expect(s.next('EADDRINUSE')).toBeNull()
    expect(seen).toEqual(['invalid-token/internal'])
  })

  it('gives up on other errors', () => {
    expect(start('127.0.0.1', 9100).start.next('EACCES')).toBeNull()
  })
})

describe('writeServerModeLog', () => {
  it('appends one JSON line per entry and moves a big log aside', () => {
    const dir = mkdtempSync(join(tmpdir(), 'server-mode-log-'))
    const file = join(dir, 'logs', 'server-mode.log')
    try {
      writeServerModeLog('warn', 'port-in-use', dir)
      writeServerModeLog('info', 'Listening', dir)
      const lines = readFileSync(file, 'utf-8').trim().split('\n').map(line => JSON.parse(line))
      expect(lines.map(l => [l.level, l.message])).toEqual([['warn', '[server-mode] port-in-use'], ['info', '[server-mode] Listening']])

      writeFileSync(file, 'x'.repeat(300 * 1024))
      writeServerModeLog('info', 'after rotation', dir)
      expect(readFileSync(file, 'utf-8')).toContain('after rotation')
      expect(readFileSync(file, 'utf-8').length).toBeLessThan(1024)
      expect(readFileSync(`${file}.1`, 'utf-8').length).toBe(300 * 1024)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('saveServerSettings', () => {
  it('rejects a short token and leaves the stored config alone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'server-mode-'))
    try {
      const file = join(dir, 'config.json')
      const serverConfig = { enabled: true, bindScope: 'loopback', port: 9100, token: TOKEN }
      writeFileSync(file, JSON.stringify({ workspaces: [], activeWorkspaceId: null, activeSessionId: null, serverConfig }))
      const result = Bun.spawnSync([
        process.execPath, '--eval',
        `const { saveServerSettings } = await import('${pathToFileURL(join(import.meta.dir, '..', 'server-mode.ts')).href}');
         const config = ${JSON.stringify(serverConfig)};
         try { saveServerSettings({ ...config, token: 'abc', port: 9200 }); console.log('SAVED') } catch (e) { console.log('REJECTED ' + e.message) }`,
      ], { env: { ...process.env, CRAFT_CONFIG_DIR: dir }, stdout: 'pipe', stderr: 'pipe' })
      expect(result.stdout.toString(), result.stderr.toString()).toContain('REJECTED Invalid token')

      expect(JSON.parse(readFileSync(file, 'utf-8')).serverConfig).toEqual(serverConfig)
      // A certificate that isn't one: refused for the network, kept unused for loopback
      const garbage = join(dir, 'garbage.pem')
      writeFileSync(garbage, 'not a certificate')
      const tryConfig = (scope: string) => Bun.spawnSync([
        process.execPath, '--eval',
        `const { saveServerSettings } = await import('${pathToFileURL(join(import.meta.dir, '..', 'server-mode.ts')).href}');
         try { saveServerSettings({ ...${JSON.stringify(serverConfig)}, bindScope: '${scope}', tlsCertPath: '${garbage}', tlsKeyPath: '${garbage}' }); console.log('SAVED') } catch (e) { console.log('REJECTED ' + e.message) }`,
      ], { env: { ...process.env, CRAFT_CONFIG_DIR: dir }, stdout: 'pipe', stderr: 'pipe' }).stdout.toString()
      expect(tryConfig('network')).toContain('REJECTED')
      expect(tryConfig('loopback')).toContain('SAVED')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
