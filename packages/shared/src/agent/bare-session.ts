/**
 * `bare` sessions (ORCHA §19): for programs that send short, tightly scoped requests over the RPC
 * server. The model sees the caller's system prompt and message and nothing else: no Claude Code
 * preset, no tools, no MCP servers, no app context blocks, no settings or CLAUDE.md from disk.
 */

import type { Options } from '@anthropic-ai/claude-agent-sdk';

export const BARE_SYSTEM_PROMPT_PRESET = 'bare';

/** System prompt of a bare session created without `systemPromptText` */
export const DEFAULT_BARE_SYSTEM_PROMPT = "Follow the user's instructions exactly.";

export function isBareSystemPromptPreset(preset: string | undefined | null): boolean {
  return preset === BARE_SYSTEM_PROMPT_PRESET;
}

/** The system prompt a bare session sends: the caller's text, else the default one-liner. */
export function bareSystemPrompt(systemPromptText?: string): string {
  return systemPromptText?.trim() ? systemPromptText : DEFAULT_BARE_SYSTEM_PROMPT;
}

/**
 * Query options that make a Claude query bare. Applied last, over the regular options.
 * `settingSources: []` keeps the CLI from loading settings and CLAUDE.md files, and
 * `strictMcpConfig` from adding MCP servers of its own (.mcp.json, user settings, plugins).
 */
export function bareQueryOptions(systemPromptText?: string): Partial<Options> {
  return {
    systemPrompt: bareSystemPrompt(systemPromptText),
    tools: [],
    mcpServers: {},
    settingSources: [],
    strictMcpConfig: true,
    plugins: [],
  };
}
