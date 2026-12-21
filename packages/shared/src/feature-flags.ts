/**
 * Feature flags for controlling experimental or in-development features.
 */

/** Safe accessor for process.env — returns undefined in browser/renderer contexts. */
function getEnv(key: string): string | undefined {
  if (typeof process !== 'undefined' && process.env) return process.env[key];
  return undefined;
}

function parseBooleanEnv(value: string | undefined): boolean | undefined {
  if (value == null) return undefined;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return undefined;
}

/**
 * Shared runtime detector for development/debug environments.
 *
 * Use this instead of app-specific debug flags (e.g., Electron main isDebugMode)
 * so behavior stays consistent across shared code and subprocess backends.
 */
export function isDevRuntime(): boolean {
  const nodeEnv = (getEnv('NODE_ENV') || '').toLowerCase();
  return nodeEnv === 'development' || nodeEnv === 'dev' || getEnv('CRAFT_DEBUG') === '1';
}

/**
 * Runtime-evaluated check for developer feedback feature.
 * Explicit env override has precedence over dev-runtime defaults.
 */
export function isDeveloperFeedbackEnabled(): boolean {
  const override = parseBooleanEnv(getEnv('CRAFT_FEATURE_DEVELOPER_FEEDBACK'));
  if (override !== undefined) return override;
  return isDevRuntime();
}

/**
 * Runtime-evaluated check for craft-agents-cli integration.
 *
 * Defaults to disabled. Override with CRAFT_FEATURE_CRAFT_AGENTS_CLI=1|0.
 */
export function isCraftAgentsCliEnabled(): boolean {
  const override = parseBooleanEnv(getEnv('CRAFT_FEATURE_CRAFT_AGENTS_CLI'));
  if (override !== undefined) return override;
  return false;
}

/**
 * Runtime-evaluated check for embedded server settings page.
 *
 * ORCHA fork: defaults to ENABLED (upstream: disabled). Turn off with
 * CRAFT_FEATURE_EMBEDDED_SERVER=0. The renderer has no process.env and learns
 * the value from the preload (`electronAPI.isServerSettingsAvailable`).
 */
export function isEmbeddedServerEnabled(): boolean {
  const override = parseBooleanEnv(getEnv('CRAFT_FEATURE_EMBEDDED_SERVER'));
  if (override !== undefined) return override;
  return true;
}

/**
 * Runtime-evaluated check for Pages sharing (Cloudflare publication).
 *
 * Server-evaluated: the renderer learns it via `pages:getShareCapabilities`,
 * never from its own process.env. Gates publish/update only — unpublish stays
 * available regardless, so disabling the flag never strands a published page.
 *
 * Upstream defaults to ENABLED as of 2026-08-27 (the Cloudflare publication
 * Worker is deployed and verified live). Publishing sends the page bundle to
 * Craft's infrastructure (https://thecraftagents.com/p/api).
 *
 * ORCHA fork: defaults to DISABLED — Orcha pages must not be published to
 * Craft's servers (same rationale as the disabled auto-update feed). The Share
 * UI is hidden and publish/republish throw PAGE_SHARING_DISABLED; unpublish
 * stays available. Opt in explicitly with CRAFT_FEATURE_PAGES_SHARING=1
 * (optionally pointing CRAFT_PAGES_SHARE_API_URL at an own Worker).
 */
export function isPagesSharingEnabled(): boolean {
  const override = parseBooleanEnv(getEnv('CRAFT_FEATURE_PAGES_SHARING'));
  if (override !== undefined) return override;
  return false;
}

export const FEATURE_FLAGS = {
  /** Enable Opus 4.7 fast mode (speed:"fast" + beta header). 6x pricing. */
  fastMode: false,
  /**
   * Enable agent developer feedback tool.
   *
   * Defaults to enabled in explicit development runtimes; disabled otherwise.
   * Override with CRAFT_FEATURE_DEVELOPER_FEEDBACK=1|0.
   */
  get developerFeedback(): boolean {
    return isDeveloperFeedbackEnabled();
  },
  /**
   * Enable craft-agent CLI guidance and guardrails.
   *
   * Defaults to disabled. Override with CRAFT_FEATURE_CRAFT_AGENTS_CLI=1|0.
   */
  get craftAgentsCli(): boolean {
    return isCraftAgentsCliEnabled();
  },
  /**
   * Enable embedded server settings page.
   *
   * ORCHA fork: defaults to ENABLED (upstream: disabled). Turn off with
   * CRAFT_FEATURE_EMBEDDED_SERVER=0.
   */
  get embeddedServer(): boolean {
    return isEmbeddedServerEnabled();
  },
  /**
   * Enable Pages sharing (publish to Cloudflare).
   *
   * ORCHA fork: defaults to DISABLED (upstream: enabled). Opt in with
   * CRAFT_FEATURE_PAGES_SHARING=1.
   */
  get pagesSharing(): boolean {
    return isPagesSharingEnabled();
  },
} as const;
