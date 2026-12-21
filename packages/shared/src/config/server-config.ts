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
}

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

/** The settings the running server was started with. */
export interface RunningServerState {
  enabled: boolean
  host: string
  port: number
  tls: boolean
  token: string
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
