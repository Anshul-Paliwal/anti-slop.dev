export type ModelTier = 'free' | 'paid';

export interface GeminiModelCapabilities {
  id: string;
  displayName: string;
  tier: ModelTier;
  structuredJson: boolean;
  thinkingLevels: string[];
  contextWindowTokens: number;
  bestFor: string;
}

/**
 * Verified Gemini API model capability matrix.
 */
export const GEMINI_MODEL_CAPABILITIES: Record<string, GeminiModelCapabilities> = {
  'gemini-3.8-flash': {
    id: 'gemini-3.8-flash',
    displayName: 'Gemini 3.8 Flash',
    tier: 'free',
    structuredJson: true,
    thinkingLevels: ['LOW', 'MEDIUM', 'HIGH'],
    contextWindowTokens: 1_000_000,
    bestFor: 'Default — software engineering, agentic code audits, and refactoring',
  },
  'gemini-4-hydrogen': {
    id: 'gemini-4-hydrogen',
    displayName: 'Gemini 4 Hydrogen',
    tier: 'free',
    structuredJson: true,
    thinkingLevels: ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
    contextWindowTokens: 1_000_000,
    bestFor: 'Flagship free-tier deep reasoning, multimodal, and complex architecture audits',
  },
  'gemini-3.6-flash': {
    id: 'gemini-3.6-flash',
    displayName: 'Gemini 3.6 Flash',
    tier: 'free',
    structuredJson: true,
    thinkingLevels: ['LOW', 'MEDIUM', 'HIGH'],
    contextWindowTokens: 1_000_000,
    bestFor: 'Balanced speed fallback when 3.8 Flash quota is busy',
  },
  'gemini-3.5-flash-lite': {
    id: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash-Lite',
    tier: 'free',
    structuredJson: true,
    thinkingLevels: ['LOW', 'MEDIUM'],
    contextWindowTokens: 1_000_000,
    bestFor: 'High-throughput, low-latency workspace triage',
  },
  'gemini-3-flash-preview': {
    id: 'gemini-3-flash-preview',
    displayName: 'Gemini 3 Flash Preview',
    tier: 'free',
    structuredJson: true,
    thinkingLevels: ['LOW', 'MEDIUM', 'HIGH'],
    contextWindowTokens: 1_000_000,
    bestFor: 'Preview Flash pool fallback',
  },
  'gemini-3.1-flash-lite': {
    id: 'gemini-3.1-flash-lite',
    displayName: 'Gemini 3.1 Flash-Lite',
    tier: 'free',
    structuredJson: true,
    thinkingLevels: ['LOW'],
    contextWindowTokens: 1_000_000,
    bestFor: 'Lightweight classification and fallback',
  },
  'gemini-4-carbon': {
    id: 'gemini-4-carbon',
    displayName: 'Gemini 4 Carbon',
    tier: 'paid',
    structuredJson: true,
    thinkingLevels: ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
    contextWindowTokens: 1_000_000,
    bestFor: 'Paid tier frontier reasoning & complex security/refactoring patches',
  },
  'gemini-4-argon': {
    id: 'gemini-4-argon',
    displayName: 'Gemini 4 Argon',
    tier: 'paid',
    structuredJson: true,
    thinkingLevels: ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
    contextWindowTokens: 1_000_000,
    bestFor: 'Paid tier heavy reasoning workloads',
  },
  'gemini-4-neon': {
    id: 'gemini-4-neon',
    displayName: 'Gemini 4 Neon',
    tier: 'paid',
    structuredJson: true,
    thinkingLevels: ['LOW', 'MEDIUM', 'HIGH'],
    contextWindowTokens: 1_000_000,
    bestFor: 'Paid tier specialized high-performance inference',
  },
};

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

const INVALID_OR_LEGACY_MODELS = new Set([
  'gemini-3.8-pro',
  'gemini-3.0-flash',
]);

/**
 * Resolve a configured model name to a supported Gemini model ID.
 * Automatically upgrades legacy/invalid IDs (2.0, 1.5, exp, 3.8-pro, 3.0-flash).
 */
export function resolveSupportedModel(configuredModel?: string): string {
  if (!configuredModel) return DEFAULT_GEMINI_MODEL;
  const trimmed = configuredModel.trim();
  if (
    !trimmed ||
    INVALID_OR_LEGACY_MODELS.has(trimmed) ||
    trimmed.includes('2.0') ||
    trimmed.includes('1.5') ||
    trimmed.includes('exp')
  ) {
    return DEFAULT_GEMINI_MODEL;
  }
  return trimmed;
}

/**
 * Return ordered free-tier fallback models when rate-limited (429) or overloaded (503).
 */
export function getFallbackModelChain(primaryModel: string): string[] {
  const candidates = [
    primaryModel,
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
  ];
  return Array.from(new Set(candidates));
}
