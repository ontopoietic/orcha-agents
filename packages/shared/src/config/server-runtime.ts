/**
 * server-runtime.json — where the embedded server really listens, for programs on
 * this machine. After a fallback that differs from the saved config. The token is
 * never written here; it stays in config.json.
 */

import { readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { CONFIG_DIR } from './paths.ts'
import type { ServerFallbackReason } from './server-config.ts'

export const SERVER_RUNTIME_FILE = 'server-runtime.json'

export interface ServerRuntime {
  host: string
  port: number
  /** Process that wrote the file: when it's gone, the file is stale */
  pid: number
  /** Unix time in milliseconds */
  startedAt: number
  fallback: ServerFallbackReason | null
}

export function writeServerRuntime(runtime: ServerRuntime, dir: string = CONFIG_DIR): void {
  const { host, port, pid, startedAt, fallback } = runtime
  const file = join(dir, SERVER_RUNTIME_FILE)
  // Rename into place: readers never see half a file, and a new file always gets mode 0600
  const temp = `${file}.${pid}.tmp`
  rmSync(temp, { force: true })
  writeFileSync(temp, JSON.stringify({ host, port, pid, startedAt, fallback }, null, 2), { encoding: 'utf-8', mode: 0o600 })
  renameSync(temp, file)
}

/** Remove the file; with `onlyPid`, only when that process wrote it. */
export function removeServerRuntime(options: { onlyPid?: number } = {}, dir: string = CONFIG_DIR): void {
  const file = join(dir, SERVER_RUNTIME_FILE)
  if (options.onlyPid !== undefined) {
    try {
      if (JSON.parse(readFileSync(file, 'utf-8')).pid !== options.onlyPid) return
    } catch {
      return
    }
  }
  rmSync(file, { force: true })
}
