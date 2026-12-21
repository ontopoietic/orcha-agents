import { afterAll, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'fs'
import { createServer, type AddressInfo } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'

const dir = mkdtempSync(join(tmpdir(), 'listen-fallback-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Runs bootstrapServer in its own process: config dir and lock file are read when modules load. */
function boot(port: number, fallback: string) {
  const script = `
    const { bootstrapServer } = await import(${JSON.stringify(join(import.meta.dir, '..', 'headless-start.ts'))});
    let asked = 0;
    try {
      const s = await bootstrapServer({
        serverToken: '0123456789abcdef', rpcHost: '127.0.0.1', rpcPort: ${port},
        createSessionManager: () => ({}), createHandlerDeps: () => ({}), registerAllRpcHandlers: () => {},
        initializeSessionManager: async () => {}, setSessionEventSink: () => {},
        initModelRefreshService: () => ({ startAll() {} }),
        listenFallback: (e) => { asked++; return ${fallback} },
      });
      console.log('RESULT ' + JSON.stringify({ port: s.port, host: s.host, token: s.token, asked }));
    } catch (e) { console.log('RESULT ' + JSON.stringify({ code: e.code, asked })) }
    process.exit(0)`
  const result = Bun.spawnSync([process.execPath, '--eval', script], {
    env: { ...process.env, CRAFT_CONFIG_DIR: dir, CRAFT_SERVER_LOCK_FILE: join(dir, 'lock') }, stdout: 'pipe', stderr: 'pipe',
  })
  const line = result.stdout.toString().split('\n').find(l => l.startsWith('RESULT '))
  expect(line, result.stderr.toString()).toBeTruthy()
  return JSON.parse(line!.slice(7))
}

describe('bootstrapServer listenFallback', () => {
  it('listens on the fallback target once and reports it', async () => {
    const holder = createServer()
    await new Promise<void>(resolve => holder.listen(0, '127.0.0.1', resolve))
    const { port } = holder.address() as AddressInfo
    try {
      const moved = boot(port, `{ host: '127.0.0.1', port: 0, token: 'fedcba9876543210' }`)
      expect(moved).toMatchObject({ host: '127.0.0.1', token: 'fedcba9876543210', asked: 1 })
      expect(moved.port).toBeGreaterThan(0)
      expect(moved.port).not.toBe(port)

      expect(boot(port, 'null')).toEqual({ code: 'EADDRINUSE', asked: 1 })
      expect(boot(port, `{ host: '127.0.0.1', port: ${port}, token: 'fedcba9876543210' }`)).toEqual({ code: 'EADDRINUSE', asked: 1 })
    } finally {
      await new Promise(resolve => holder.close(resolve))
    }
  })
})
