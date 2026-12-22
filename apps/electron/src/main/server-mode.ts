/**
 * Embedded server startup helpers (ORCHA §18): how the app gets around a port or
 * token it can't use, and saving the Server settings page.
 */

import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'fs'
import { createServer } from 'net'
import { join } from 'path'
import { randomUUID } from 'crypto'
import {
  assertServerConfigSavable,
  decideServerFallback,
  getServerConfig,
  isLoopbackHost,
  setServerConfig,
} from '@craft-agent/shared/config'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import type { ServerConfig, ServerFallback } from '@craft-agent/shared/config/server-config'
import type { ListenTarget } from '@craft-agent/server-core/bootstrap'
import { loadServerTls } from '@craft-agent/server-core/transport/tls'

const LOG_MAX_BYTES = 256 * 1024

/**
 * Always-on log at CONFIG_DIR/logs/server-mode.log: packaged builds turn the main log
 * off, so a fallback or a failed start would leave no trace. Never pass a token.
 */
export function writeServerModeLog(level: 'info' | 'warn' | 'error', message: string, dir: string = CONFIG_DIR): void {
  const file = join(dir, 'logs', 'server-mode.log')
  try {
    mkdirSync(join(dir, 'logs'), { recursive: true })
    if (existsSync(file) && statSync(file).size > LOG_MAX_BYTES) renameSync(file, `${file}.1`)
    appendFileSync(file, `${JSON.stringify({ timestamp: new Date().toISOString(), level, message: `[server-mode] ${message}` })}\n`)
  } catch {
    // Logging must not keep the app from starting
  }
}

/**
 * Whether 127.0.0.1:port is free. macOS lets us bind 0.0.0.0:port while another
 * program holds 127.0.0.1:port, and this app's windows would then reach that program.
 */
export function isLoopbackPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer()
    probe.once('error', (error: NodeJS.ErrnoException) => resolve(error.code !== 'EADDRINUSE'))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
  })
}

/** Where the server listens at startup, with at most one step away from `requested`. */
export class ServerStart {
  fallback: ServerFallback | null = null

  constructor(
    readonly requested: ListenTarget,
    private readonly tokenValid: boolean,
    private readonly onFallback: (fallback: ServerFallback) => void,
  ) {}

  /** The first target to try: a known problem is avoided before listening. */
  async firstTarget(): Promise<ListenTarget> {
    if (!this.tokenValid) return this.next() ?? this.requested
    const { host, port } = this.requested
    if ((host === '0.0.0.0' || host === '::') && port > 0 && !(await isLoopbackPortFree(port))) {
      return this.next('EADDRINUSE') ?? this.requested
    }
    return this.requested
  }

  /** The target after a failed attempt, or null when there is no way around it. */
  next(errorCode?: string): ListenTarget | null {
    if (this.fallback) return null
    this.fallback = decideServerFallback({
      bindScope: isLoopbackHost(this.requested.host) ? 'loopback' : 'network',
      tokenValid: this.tokenValid,
      errorCode,
    })
    if (!this.fallback) return null
    this.onFallback(this.fallback)
    return {
      host: '127.0.0.1',
      port: 0,
      token: this.fallback.mode === 'loopback' ? this.requested.token : randomUUID(),
    }
  }
}

/** Save the Server settings page; throws when the config can't work. */
export function saveServerSettings(config: ServerConfig): void {
  assertServerConfigSavable(config, { storedToken: getServerConfig().token, fileExists: existsSync })
  // Upstream (OSS #1201): refuse a certificate pair the server couldn't use. Only the network
  // listener uses one; "Nur dieser Mac" keeps a stored pair unused (ORCHA §18).
  if (config.bindScope === 'network') {
    const tls = loadServerTls(config.tlsCertPath, config.tlsKeyPath)
    if (tls.status === 'error') throw new Error(tls.error)
  }
  setServerConfig(config)
}
