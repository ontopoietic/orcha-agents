import { describe, expect, it } from 'bun:test'
import { join } from 'path'
import { pathToFileURL } from 'url'

const MENU_SCHEMA = pathToFileURL(join(import.meta.dir, '..', 'menu-schema.ts')).href

/** SETTINGS_ITEMS is built when the module loads, so each case needs its own process. */
function serverPageListed(electronAPI: string): boolean {
  const result = Bun.spawnSync([
    process.execPath, '--eval',
    `globalThis.window = { electronAPI: ${electronAPI} };
     const { SETTINGS_ITEMS } = await import('${MENU_SCHEMA}');
     console.log('RESULT ' + SETTINGS_ITEMS.some(item => item.id === 'server'));`,
  ], { stdout: 'pipe', stderr: 'pipe' })
  expect(result.exitCode, result.stderr.toString()).toBe(0)
  return result.stdout.toString().includes('RESULT true')
}

describe('Server page in the settings menu', () => {
  it('follows what the preload reports', () => {
    expect(serverPageListed('{ isServerSettingsAvailable: () => true }')).toBe(true)
    expect(serverPageListed('{ isServerSettingsAvailable: () => false }')).toBe(false)
  })

  it('is hidden when the host does not report it', () => {
    expect(serverPageListed('{}')).toBe(false)
  })
})
