import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import {
  DEFAULT_SERVER_CONFIG,
  normalizeServerConfig,
  resolveServerBinding,
  serverNeedsRestart,
  type ServerConfig,
} from '../server-config.ts'

const STORAGE_MODULE_PATH = pathToFileURL(join(import.meta.dir, '..', 'storage.ts')).href

const loopback: ServerConfig = { enabled: true, bindScope: 'loopback', port: 9100, token: 'tok' }
const network: ServerConfig = { ...loopback, bindScope: 'network' }
const certificate = { tlsCertPath: '/cert.pem', tlsKeyPath: '/key.pem' }

describe('resolveServerBinding', () => {
  it('derives the host from enabled and bindScope', () => {
    expect(resolveServerBinding(loopback).host).toBe('127.0.0.1')
    expect(resolveServerBinding(network).host).toBe('0.0.0.0')
  })

  it('stays on loopback while server mode is off, whatever the scope', () => {
    expect(resolveServerBinding({ ...network, enabled: false }).host).toBe('127.0.0.1')
    expect(resolveServerBinding(DEFAULT_SERVER_CONFIG).host).toBe('127.0.0.1')
  })

  it('lets CRAFT_RPC_HOST win over every config', () => {
    for (const config of [loopback, network, DEFAULT_SERVER_CONFIG]) {
      expect(resolveServerBinding(config, '192.168.1.5').host).toBe('192.168.1.5')
    }
    expect(resolveServerBinding(network, '127.0.0.1').host).toBe('127.0.0.1')
  })

  it('uses the certificate for the network only', () => {
    expect(resolveServerBinding({ ...network, ...certificate }).tls).toBe(true)
    expect(resolveServerBinding({ ...loopback, ...certificate }).tls).toBe(false)
    expect(resolveServerBinding({ ...loopback, ...certificate }, '0.0.0.0').tls).toBe(true)
    expect(resolveServerBinding({ ...network, tlsCertPath: '/cert.pem' }).tls).toBe(false)
  })
})

describe('normalizeServerConfig', () => {
  it('reads an enabled config from before bindScope as network', () => {
    expect(normalizeServerConfig({ enabled: true, port: 9200, token: 'tok' }))
      .toEqual({ enabled: true, bindScope: 'network', port: 9200, token: 'tok' })
  })

  it('reads a disabled config from before bindScope as loopback', () => {
    expect(normalizeServerConfig({ enabled: false, port: 9100 }).bindScope).toBe('loopback')
  })

  it('keeps an explicit scope and never opens the network for an unknown one', () => {
    expect(normalizeServerConfig(loopback)).toEqual(loopback)
    expect(normalizeServerConfig(network)).toEqual(network)
    expect(normalizeServerConfig({ enabled: true, port: 9100, bindScope: 'lan' }).bindScope).toBe('loopback')
  })
})

describe('serverNeedsRestart', () => {
  const running = { enabled: true, host: '127.0.0.1', port: 9100, tls: false, token: 'tok' }

  it('is false when the saved config matches, an unused certificate included', () => {
    expect(serverNeedsRestart(loopback, running)).toBe(false)
    expect(serverNeedsRestart({ ...loopback, ...certificate }, running)).toBe(false)
  })

  it('is true after a change of scope, port, token or mode', () => {
    expect(serverNeedsRestart(network, running)).toBe(true)
    expect(serverNeedsRestart({ ...loopback, port: 9101 }, running)).toBe(true)
    expect(serverNeedsRestart({ ...loopback, token: 'other' }, running)).toBe(true)
    expect(serverNeedsRestart({ ...loopback, enabled: false }, running)).toBe(true)
  })

  it('ignores the random port and token while server mode is off', () => {
    expect(serverNeedsRestart(DEFAULT_SERVER_CONFIG, { ...running, enabled: false, port: 51234, token: 'random' })).toBe(false)
  })
})

describe('stored server config', () => {
  /** Runs `code` against storage.ts in a subprocess with its own config dir. */
  function run(serverConfig: unknown, code: string) {
    const dir = mkdtempSync(join(tmpdir(), 'server-config-'))
    const file = join(dir, 'config.json')
    try {
      writeFileSync(file, JSON.stringify({ workspaces: [], activeWorkspaceId: null, activeSessionId: null, serverConfig }))
      const result = Bun.spawnSync([
        process.execPath, '--eval',
        `const { getServerConfig, setServerConfig } = await import('${STORAGE_MODULE_PATH}');
         const out = (() => { ${code} })();
         console.log('RESULT ' + JSON.stringify(out));`,
      ], { env: { ...process.env, CRAFT_CONFIG_DIR: dir }, stdout: 'pipe', stderr: 'pipe' })
      expect(result.exitCode, result.stderr.toString()).toBe(0)
      const line = result.stdout.toString().split('\n').find(l => l.startsWith('RESULT '))!
      return { result: JSON.parse(line.slice(7)), stored: JSON.parse(readFileSync(file, 'utf-8')).serverConfig }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  it('migrates an old enabled config to network on read', () => {
    const { result } = run({ enabled: true, port: 9100, token: 'tok' }, 'return getServerConfig()')
    expect(result).toEqual({ enabled: true, bindScope: 'network', port: 9100, token: 'tok' })
  })

  it('defaults to loopback without a stored config', () => {
    expect(run(undefined, 'return getServerConfig()').result).toEqual(DEFAULT_SERVER_CONFIG)
  })

  it('generates a token on the first enable and keeps it on later saves without one', () => {
    const { result, stored } = run(undefined, `
      const save = (extra) => { setServerConfig({ enabled: true, bindScope: 'loopback', port: 9100, ...extra }); return getServerConfig().token };
      return [save({}), save({ port: 9200 }), save({ enabled: false }), save({})]`)
    expect(result[0]).toBeTruthy()
    expect(new Set(result).size).toBe(1)
    expect(stored.token).toBe(result[0])
  })
})
