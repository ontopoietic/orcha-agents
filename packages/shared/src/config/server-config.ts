/**
 * Server mode configuration — controls whether other programs can connect to
 * the Electron app's embedded WS RPC server.
 *
 * When enabled, the server listens on a fixed port with a stable token instead
 * of a random port and a per-launch token. `bindScope` decides who can reach
 * it: programs on this machine only, or the network.
 */

/** 'loopback' = this machine only (127.0.0.1), 'network' = all interfaces (0.0.0.0) */
export type ServerBindScope = 'loopback' | 'network'

export interface ServerConfig {
  /** Whether server mode is active (fixed port and stable token) */
  enabled: boolean
  /** Who can reach the server while server mode is on */
  bindScope: ServerBindScope
  /** Fixed port to listen on (default 9100) */
  port: number
  /** Path to PEM certificate file (enables TLS / wss://) */
  tlsCertPath?: string
  /** Path to PEM private key file (required when cert is set) */
  tlsKeyPath?: string
  /** Stable auth token for clients (auto-generated on first enable) */
  token?: string
}

export interface ServerStatus {
  /** Whether the server is currently running */
  running: boolean
  /** Current bind address */
  host: string
  /** Current port */
  port: number
  /** Whether TLS is active */
  tls: boolean
  /** Full connection URL (ws:// or wss://) */
  url: string
  /** Current auth token */
  token: string
  /** Whether saved config differs from running config (restart needed) */
  needsRestart: boolean
  /** True when server is bound to a network address without TLS */
  insecureWarning: boolean
  /** Why the server didn't start as configured, null when it did */
  fallback: ServerFallbackReason | null
  /** Whether other programs can connect with the saved token */
  acceptsClients: boolean
  /** Port the server was meant to use (differs from `port` after a fallback) */
  requestedPort: number
}

export type ServerFallbackReason = 'port-in-use' | 'invalid-token'

export const DEFAULT_SERVER_CONFIG: ServerConfig = {
  enabled: false,
  bindScope: 'loopback',
  port: 9100,
}

/**
 * Fill in `bindScope` for configs written before the field existed. Server mode
 * always meant the network then, so an enabled config keeps that. Everything
 * else, an unknown value included, gets the loopback default.
 */
export function normalizeServerConfig(
  config: Omit<ServerConfig, 'bindScope'> & { bindScope?: unknown },
): ServerConfig {
  const { bindScope } = config
  if (bindScope === 'loopback' || bindScope === 'network') return { ...config, bindScope }
  return { ...config, bindScope: bindScope === undefined && config.enabled ? 'network' : 'loopback' }
}

export function isLoopbackHost(host: string): boolean {
  return ['127.0.0.1', 'localhost', '::1'].includes(host)
}

export interface ServerBinding {
  host: string
  /** Whether the configured certificate applies. A loopback-only server is always plain ws://. */
  tls: boolean
}

/** Where the embedded server listens. `hostOverride` (CRAFT_RPC_HOST) wins over the config. */
export function resolveServerBinding(config: ServerConfig, hostOverride?: string): ServerBinding {
  const network = config.enabled && config.bindScope === 'network'
  const host = hostOverride ?? (network ? '0.0.0.0' : '127.0.0.1')
  const hasCertificate = !!(config.tlsCertPath && config.tlsKeyPath)
  return {
    host,
    tls: config.enabled && hasCertificate && (network || !isLoopbackHost(host)),
  }
}

/** The settings the running server was meant to start with (before any fallback). */
export interface RunningServerState {
  enabled: boolean
  host: string
  port: number
  tls: boolean
  token: string
}

export const MIN_SERVER_TOKEN_LENGTH = 16

/** Tokens the server refuses to start with (see validateTokenEntropy in server-core's bootstrap). */
export function isValidServerToken(token: unknown): token is string {
  return typeof token === 'string' && token.length >= MIN_SERVER_TOKEN_LENGTH && new Set(token).size > 1
}

export interface ServerFallback {
  reason: ServerFallbackReason
  /**
   * 'loopback': same server on a free port, with the saved token.
   * 'internal': as if server mode were off, so only this app's own windows connect.
   */
  mode: 'loopback' | 'internal'
}

/**
 * What to do when the server can't start as configured; null = no way around it.
 * Remote clients expect the fixed port, so the network server never moves to another one.
 */
export function decideServerFallback(problem: {
  bindScope: ServerBindScope
  tokenValid: boolean
  errorCode?: string
}): ServerFallback | null {
  if (!problem.tokenValid) return { reason: 'invalid-token', mode: 'internal' }
  if (problem.errorCode !== 'EADDRINUSE') return null
  return { reason: 'port-in-use', mode: problem.bindScope === 'loopback' ? 'loopback' : 'internal' }
}

/**
 * Throws when `config` can't be saved. `storedToken` is what a save without a token keeps;
 * with neither, saving generates a token. A bad token doesn't block turning server mode off.
 */
export function assertServerConfigSavable(
  config: ServerConfig,
  env: { storedToken?: string; fileExists: (path: string) => boolean },
): void {
  if (!Number.isInteger(config.port) || config.port < 1024 || config.port > 65535) {
    throw new Error(`Port must be between 1024 and 65535, got ${config.port}`)
  }
  const token = config.token || env.storedToken
  if (config.enabled && token && !isValidServerToken(token)) {
    throw new Error(`Invalid token: use at least ${MIN_SERVER_TOKEN_LENGTH} random characters`)
  }
  // The certificate is unused, and hidden in the UI, on loopback
  if (config.bindScope === 'loopback') return
  if (config.tlsCertPath && !env.fileExists(config.tlsCertPath)) {
    throw new Error(`Certificate file not found: ${config.tlsCertPath}`)
  }
  if (config.tlsKeyPath && !env.fileExists(config.tlsKeyPath)) {
    throw new Error(`Private key file not found: ${config.tlsKeyPath}`)
  }
}

/** Whether the saved config would start the server differently from how it runs now. */
export function serverNeedsRestart(saved: ServerConfig, running: RunningServerState, hostOverride?: string): boolean {
  if (saved.enabled !== running.enabled) return true
  // With server mode off the running port and token are random: nothing to compare.
  if (!saved.enabled) return false
  const binding = resolveServerBinding(saved, hostOverride)
  return binding.host !== running.host
    || binding.tls !== running.tls
    || saved.port !== running.port
    || (saved.token ?? '') !== running.token
}
