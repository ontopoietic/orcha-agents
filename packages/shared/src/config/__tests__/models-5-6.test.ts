import { describe, expect, it } from 'bun:test'
import { DEFAULT_MODEL, getModelContextWindow, getModelIdByShortName, isAdaptiveThinkingAlwaysOnModel } from '../models.ts'

describe('Claude 5.6 models (ORCHA)', () => {
  it('get the 1M window, so sessions request it instead of falling back to 200k', () => {
    expect(getModelContextWindow('claude-opus-5-6')).toBe(1_000_000)
    expect(getModelContextWindow('claude-sonnet-5-6')).toBe(1_000_000)
  })

  it('always think, like the 5.5 family', () => {
    for (const id of ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-6', 'claude-opus-5-7']) {
      expect(isAdaptiveThinkingAlwaysOnModel(id)).toBe(true)
    }
    expect(isAdaptiveThinkingAlwaysOnModel('claude-opus-5')).toBe(false)
  })

  it('leave the default model of new connections on 5.5', () => {
    expect(DEFAULT_MODEL).toBe('claude-opus-5-5')
    expect(getModelIdByShortName('Sonnet')).toBe('claude-sonnet-5-5')
  })
})
