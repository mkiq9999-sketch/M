/**
 * Central server-only AI model, request limit, and runtime configuration.
 * API keys are always read exclusively from process.env and never hardcoded.
 */

export function resolveCanonicalModelName(raw?: string): string {
  const trimmed = raw?.replace(/^models\//i, '').trim();
  if (!trimmed) return 'gemini-helium';
  if (/flash-latest|gemini-flash|helium/i.test(trimmed)) return 'gemini-helium';
  if (/flash-lite|lite/i.test(trimmed)) return 'gemini-3.5-flash-lite';
  if (/hydrogen/i.test(trimmed)) return 'gemini-4-hydrogen';
  if (/neon|pro/i.test(trimmed)) return 'gemini-4-neon';
  return trimmed;
}

export const AI_MODELS = {
  primary: resolveCanonicalModelName(process.env.GEMINI_MODEL),
  fallback: 'gemini-4-hydrogen',
  fast: 'gemini-3.5-flash-lite',
  transcribe: 'gemini-3.5-transcribe',
  embedding: 'gemini-embedding-2',
} as const;

export const GENERATION_MODEL_CHAIN = [
  AI_MODELS.primary,
  AI_MODELS.fast,
  AI_MODELS.fallback,
] as const;

export const REQUEST_TIMEOUTS = {
  perModelMs: 22_000,
  totalRequestMs: 70_000,
} as const;

export type ThinkingLevelOption = 'minimal' | 'low' | 'medium' | 'high';

/**
 * Returns a responsive per-model timeout so a stalled primary attempt
 * fails over promptly to fast/fallback models instead of hanging 40s.
 */
export function getPerModelTimeoutMs(
  model: string,
  thinking: ThinkingLevelOption,
): number {
  if (/flash-lite/i.test(model)) {
    return 16_000;
  }
  if (/helium/i.test(model)) {
    return thinking === 'medium' || thinking === 'high' ? 20_000 : 18_000;
  }
  return 26_000;
}

/**
 * Resolves the safe thinking level for the selected model.
 * Automatically downgrades MINIMAL to LOW on gemini-4-* models where MINIMAL is unsupported,
 * and steps down MEDIUM on fallback attempts after a slower primary attempt.
 */
export function resolveThinkingLevel(
  model: string,
  desired: ThinkingLevelOption,
  attemptIndex = 0,
): ThinkingLevelOption {
  let effective = desired;
  if (attemptIndex > 0 && effective === 'medium') {
    effective = 'low';
  }
  if (/^gemini-4-/i.test(model) && effective === 'minimal') {
    return 'low';
  }
  return effective;
}

export const BODY_LIMITS = {
  standard: '1mb',
  upload: '25mb',
} as const;

const MIN_OWNER_PASSWORD_LEN = 12;

export const AUTH_LIMITS = {
  minUsernameLen: 2,
  minOwnerPinLen: MIN_OWNER_PASSWORD_LEN,
  minOwnerInitialPasswordLen: MIN_OWNER_PASSWORD_LEN,
  minStandardPasswordLen: 8,
  sessionTtlMs: 12 * 60 * 60 * 1000, // 12 hours
} as const;

export const RATE_LIMITS = {
  login: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 10,
  },
  generate: {
    windowMs: 60 * 1000, // 1 minute
    limit: 10,
  },
} as const;

/**
 * Parses TRUST_PROXY as a non-negative integer hop count.
 * Never returns boolean true.
 */
export function getTrustProxyHops(): number {
  const raw = process.env.TRUST_PROXY?.trim();
  if (!raw || raw.toLowerCase() === 'true' || raw.toLowerCase() === 'false') {
    return 0;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10) {
    return 0;
  }
  return parsed;
}

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}
