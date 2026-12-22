import { expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

it('stores bare sessions with their system prompt, keeps them after a restart and on Claude only', () => {
  // Config paths are captured at import time: a subprocess keeps the workspace isolated.
  const configDir = mkdtempSync(join(tmpdir(), 'bare-session-'))
  try {
    const result = Bun.spawnSync([process.execPath, '-e', `
      import assert from 'node:assert/strict'
      import { join } from 'node:path'
      import { addWorkspace, saveConfig, loadStoredConfig } from '@craft-agent/shared/config'
      import { loadSession } from '@craft-agent/shared/sessions'
      import { SessionManager } from './packages/server-core/src/sessions/SessionManager.ts'

      saveConfig({
        workspaces: [], activeWorkspaceId: null, activeSessionId: null,
        llmConnections: [
          { slug: 'claude', name: 'Claude', providerType: 'anthropic', authType: 'api_key', createdAt: 1 },
          { slug: 'pi', name: 'Pi', providerType: 'pi', authType: 'api_key', piAuthProvider: 'openai', createdAt: 1 },
        ],
        defaultLlmConnection: 'claude',
      })
      const workspace = addWorkspace({ name: 'Test', rootPath: join(process.env.CRAFT_CONFIG_DIR, 'workspace') })
      const sm = new SessionManager()

      const bare = await sm.createSession(workspace.id, {
        systemPromptPreset: 'bare',
        systemPromptText: 'Answer only in the requested format.',
        enabledSourceSlugs: ['github', 'linear'],
        name: 'Program call',
      })
      assert.equal(bare.systemPromptPreset, 'bare')
      // Sources are ignored: they would only connect MCP servers nothing uses
      assert.deepEqual(bare.enabledSourceSlugs, [])

      const mini = await sm.createSession(workspace.id, { systemPromptPreset: 'mini' })
      const plain = await sm.createSession(workspace.id, { systemPromptText: 'not used without bare' })
      await sm.flushAllSessions()

      const stored = loadSession(workspace.rootPath, bare.id)
      assert.equal(stored.systemPromptPreset, 'bare')
      assert.equal(stored.systemPromptText, 'Answer only in the requested format.')
      assert.deepEqual(stored.enabledSourceSlugs, [])
      // mini and default sessions keep their unchanged headers
      for (const id of [mini.id, plain.id]) {
        assert.equal(loadSession(workspace.rootPath, id).systemPromptPreset, undefined)
        assert.equal(loadSession(workspace.rootPath, id).systemPromptText, undefined)
      }

      // Another manager reads the session from disk, as after an app restart (resume)
      const restarted = new SessionManager()
      // The disk load initialize() runs in the background, without its unrelated startup work
      await restarted['loadSessionsFromDiskAsync']()
      const resumed = await restarted.getSession(bare.id)
      assert.equal(resumed.systemPromptPreset, 'bare')
      assert.equal(resumed.systemPromptText, 'Answer only in the requested format.')

      // Not on another backend, neither when created nor by switching before the first message
      await assert.rejects(
        sm.createSession(workspace.id, { systemPromptPreset: 'bare', llmConnection: 'pi' }),
        /needs a Claude connection/,
      )
      await assert.rejects(sm.setSessionConnection(bare.id, 'pi'), /needs a Claude connection/)
      await sm.flushAllSessions()
      console.log('OK')
    `], {
      cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
      env: { ...process.env, CRAFT_CONFIG_DIR: configDir },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    if (result.exitCode !== 0) throw new Error(result.stderr.toString().slice(-4000))
    expect(result.stdout.toString()).toContain('OK')
  } finally {
    rmSync(configDir, { recursive: true, force: true })
  }
}, 30_000)
