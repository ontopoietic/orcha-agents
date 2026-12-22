import { describe, expect, it } from 'bun:test'
import { bareQueryOptions, DEFAULT_BARE_SYSTEM_PROMPT, isBareSystemPromptPreset } from '../bare-session.ts'

describe('bare session query options', () => {
  it("send the caller's system prompt as a plain string, with no tools, MCP servers or settings", () => {
    expect(bareQueryOptions('Answer only in the requested format.')).toEqual({
      systemPrompt: 'Answer only in the requested format.',
      tools: [],
      mcpServers: {},
      settingSources: [],
      strictMcpConfig: true,
      plugins: [],
    })
  })

  it('fall back to a one-line prompt without systemPromptText', () => {
    for (const text of [undefined, '', '   ']) {
      expect(bareQueryOptions(text).systemPrompt).toBe(DEFAULT_BARE_SYSTEM_PROMPT)
    }
  })

  it('apply to the bare preset only', () => {
    expect(isBareSystemPromptPreset('bare')).toBe(true)
    for (const preset of [undefined, null, 'default', 'mini', 'Bare']) {
      expect(isBareSystemPromptPreset(preset)).toBe(false)
    }
  })
})
