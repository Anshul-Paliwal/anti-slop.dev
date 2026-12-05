import * as vscode from 'vscode';
import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_CAPABILITIES,
  getFallbackModelChain,
  resolveSupportedModel,
} from './models';

export interface ApiKeyStatus {
  configured: boolean;
  valid: boolean;
  source: 'secrets' | 'config' | 'env' | 'none';
  model: string;
  errorMessage?: string;
}

export interface GenerateOptions {
  customModel?: string;
  maxRetries?: number;
  onRetryNotice?: (msg: string) => void;
  jsonMode?: boolean;
}

export function cleanApiKey(rawKey: string): string {
  let key = rawKey.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'")) ||
    (key.startsWith('`') && key.endsWith('`'))
  ) {
    key = key.slice(1, -1).trim();
  }
  if (key.includes('=')) {
    key = key.split('=').pop()!.trim();
  }
  if (key.toLowerCase().startsWith('bearer ')) {
    key = key.slice(7).trim();
  }
  return key;
}

export class GeminiService {
  private static instance: GeminiService | null = null;
  private genAI: GoogleGenAI | null = null;
  private activeModelName: string = DEFAULT_GEMINI_MODEL;
  private lastRequestTimestamp: number = 0;
  private outputChannel: vscode.OutputChannel;

  private constructor(private context: vscode.ExtensionContext) {
    this.outputChannel = vscode.window.createOutputChannel('Anti-Slop: Gemini');
    this.refreshModelConfig();
  }

  static getInstance(context: vscode.ExtensionContext): GeminiService {
    if (!GeminiService.instance) {
      GeminiService.instance = new GeminiService(context);
    }
    return GeminiService.instance;
  }

  refreshModelConfig(): void {
    const config = vscode.workspace.getConfiguration('antiSlop');
    const configuredModel = config.get<string>('model');
    this.activeModelName = resolveSupportedModel(configuredModel);
  }

  getActiveModelName(): string {
    return this.activeModelName;
  }

  getActiveModelCapabilities() {
    return (
      GEMINI_MODEL_CAPABILITIES[this.activeModelName] ||
      GEMINI_MODEL_CAPABILITIES[DEFAULT_GEMINI_MODEL]
    );
  }

  async getApiKey(): Promise<{ key: string | undefined; source: ApiKeyStatus['source'] }> {
    try {
      const secretKey = await this.context.secrets.get('antiSlop.geminiApiKey');
      if (secretKey && secretKey.trim().length > 0) {
        return { key: cleanApiKey(secretKey), source: 'secrets' };
      }
    } catch {
      // fallback
    }

    const config = vscode.workspace.getConfiguration('antiSlop');
    const configKey = config.get<string>('geminiApiKey');
    if (configKey && configKey.trim().length > 0) {
      return { key: cleanApiKey(configKey), source: 'config' };
    }

    const envKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (envKey && envKey.trim().length > 0) {
      return { key: cleanApiKey(envKey), source: 'env' };
    }

    return { key: undefined, source: 'none' };
  }

  async storeApiKey(apiKey: string): Promise<void> {
    const cleaned = cleanApiKey(apiKey);
    await this.context.secrets.store('antiSlop.geminiApiKey', cleaned);
    this.genAI = new GoogleGenAI({ apiKey: cleaned });
  }

  async clearApiKey(): Promise<void> {
    await this.context.secrets.delete('antiSlop.geminiApiKey');
    const config = vscode.workspace.getConfiguration('antiSlop');
    await config.update('geminiApiKey', '', vscode.ConfigurationTarget.Global);
    this.genAI = null;
  }

  async validateApiKey(keyToTest?: string): Promise<{ valid: boolean; error?: string }> {
    let key = keyToTest ? cleanApiKey(keyToTest) : undefined;
    if (!key) {
      const res = await this.getApiKey();
      key = res.key;
    }

    if (!key) {
      return { valid: false, error: 'No API key provided' };
    }

    const client = new GoogleGenAI({ apiKey: key });
    const modelsToTry = getFallbackModelChain(this.activeModelName);

    for (const candidateModel of modelsToTry) {
      try {
        const response = await client.models.generateContent({
          model: candidateModel,
          contents: 'Respond with OK',
        });

        if (response.text || response.candidates?.length) {
          this.activeModelName = candidateModel;
          return { valid: true };
        }
      } catch (err: any) {
        const msg = err?.message || String(err);

        if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
          this.outputChannel.appendLine(`Candidate ${candidateModel} busy (503). Trying fallback...`);
          continue;
        }

        if (msg.includes('API_KEY_INVALID') || msg.includes('INVALID_ARGUMENT')) {
          return {
            valid: false,
            error:
              'The provided Gemini API key is invalid. Verify it at https://aistudio.google.com/app/apikey',
          };
        }

        if (msg.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED') || msg.includes('401')) {
          return {
            valid: false,
            error: 'Authentication error (401). Verify that your key was copied completely.',
          };
        }

        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
          return {
            valid: true,
            error: 'Gemini Free Tier rate limit reached. Key is valid, but currently throttled.',
          };
        }
      }
    }

    return {
      valid: true,
      error:
        'Google servers are temporarily experiencing high demand (503). Your key is valid and will retry automatically.',
    };
  }

  async ensureInitialized(): Promise<boolean> {
    const { key } = await this.getApiKey();
    if (!key) {
      return false;
    }
    this.genAI = new GoogleGenAI({ apiKey: key });
    this.refreshModelConfig();
    return true;
  }

  async generateWithRetry(
    prompt: string,
    customModelOrOpts?: string | GenerateOptions,
    maxRetriesArg: number = 4,
    onRetryNoticeArg?: (msg: string) => void
  ): Promise<string> {
    const opts: GenerateOptions =
      typeof customModelOrOpts === 'object'
        ? customModelOrOpts
        : {
            customModel: customModelOrOpts,
            maxRetries: maxRetriesArg,
            onRetryNotice: onRetryNoticeArg,
          };

    const maxRetries = opts.maxRetries ?? 4;
    const onRetryNotice = opts.onRetryNotice;

    const { key } = await this.getApiKey();
    if (!key) {
      throw new Error('Gemini API key is not configured.');
    }

    const client = new GoogleGenAI({ apiKey: key });
    const initialModel = resolveSupportedModel(opts.customModel || this.activeModelName);
    const fallbackChain = getFallbackModelChain(initialModel);
    let modelIndex = 0;

    const now = Date.now();
    const timeSinceLast = now - this.lastRequestTimestamp;
    const minSpacingMs = 1200;
    if (timeSinceLast < minSpacingMs) {
      await new Promise((resolve) => setTimeout(resolve, minSpacingMs - timeSinceLast));
    }

    let attempt = 0;
    let delayMs = 2000;

    while (attempt <= maxRetries) {
      const currentModel = fallbackChain[Math.min(modelIndex, fallbackChain.length - 1)];
      const caps = GEMINI_MODEL_CAPABILITIES[currentModel];
      const useJson = Boolean(opts.jsonMode && caps?.structuredJson !== false);

      try {
        this.lastRequestTimestamp = Date.now();
        const response = await client.models.generateContent({
          model: currentModel,
          contents: prompt,
          ...(useJson
            ? { config: { responseMimeType: 'application/json' } }
            : {}),
        });

        return (
          response.text ||
          response.candidates?.[0]?.content?.parts?.[0]?.text ||
          ''
        );
      } catch (err: any) {
        const message = err?.message || String(err);

        // Model 404 -> step to next fallback model in chain
        if (message.includes('404') && modelIndex + 1 < fallbackChain.length) {
          modelIndex++;
          this.outputChannel.appendLine(
            `Model ${currentModel} unavailable (404). Switching to ${fallbackChain[modelIndex]}.`
          );
          attempt++;
          continue;
        }

        const isOverloaded =
          message.includes('503') ||
          message.includes('UNAVAILABLE') ||
          message.includes('high demand');

        const isRateLimit =
          message.includes('429') ||
          message.includes('RESOURCE_EXHAUSTED') ||
          message.includes('rate limit');

        if ((isOverloaded || isRateLimit) && attempt < maxRetries) {
          attempt++;
          if (modelIndex + 1 < fallbackChain.length) {
            modelIndex++;
            const nextModel = fallbackChain[modelIndex];
            const notice = `${currentModel} throttled/busy. Switching to ${nextModel} pool...`;
            this.outputChannel.appendLine(notice);
            if (onRetryNotice) onRetryNotice(notice);
            await new Promise((resolve) => setTimeout(resolve, 1200));
            continue;
          }

          const waitSec = Math.round(delayMs / 1000);
          const notice = `Gemini Free Tier rate limit reached. Pausing for ${waitSec}s (retry ${attempt}/${maxRetries})...`;
          this.outputChannel.appendLine(notice);
          if (onRetryNotice) onRetryNotice(notice);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          delayMs = Math.min(15000, delayMs * 2);
          continue;
        }

        if (message.includes('API_KEY_INVALID')) {
          throw new Error(
            'Invalid Gemini API key. Reconfigure via "Anti-Slop: Configure Gemini API Key".'
          );
        }

        this.outputChannel.appendLine(`Gemini Error: ${message}`);
        throw err;
      }
    }

    throw new Error('Failed to generate content after retries.');
  }

  static async openAiStudioForFreeKey(): Promise<void> {
    const url = vscode.Uri.parse('https://aistudio.google.com/app/apikey');
    await vscode.env.openExternal(url);
  }
}
