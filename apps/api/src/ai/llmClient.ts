import { env } from '../config/env.js';

export interface LlmGenerateInput {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export interface LlmClient {
  readonly provider: string;
  isConfigured(): boolean;
  generateText(input: LlmGenerateInput): Promise<string | null>;
}

/**
 * Provider-agnostic LLM client fetching API keys strictly from `.env` (`env`).
 * Returns `null` when running in `'mock'` mode, missing a key, or on transient failure
 * so callers can safely apply deterministic fallbacks.
 */
export class EnvLlmClient implements LlmClient {
  readonly provider: string;

  constructor(
    provider: 'gemini' | 'groq' | 'openrouter' | 'mock' = env.AI_PROVIDER,
    private readonly model: string = env.AI_MODEL,
  ) {
    this.provider = provider;
  }

  isConfigured(): boolean {
    if (this.provider === 'gemini') return Boolean(env.GEMINI_API_KEY);
    if (this.provider === 'groq') return Boolean(env.GROQ_API_KEY);
    if (this.provider === 'openrouter') return Boolean(env.OPENROUTER_API_KEY);
    return false;
  }

  async generateText(input: LlmGenerateInput): Promise<string | null> {
    if (!this.isConfigured()) {
      return null;
    }

    const timeoutMs = input.timeoutMs ?? 4500;
    const temperature = input.temperature ?? 0.2;
    const maxTokens = input.maxTokens ?? 160;

    try {
      if (this.provider === 'gemini' && env.GEMINI_API_KEY) {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          this.model,
        )}:generateContent`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': env.GEMINI_API_KEY,
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: input.systemPrompt }],
            },
            contents: [{ role: 'user', parts: [{ text: input.userPrompt }] }],
            generationConfig: {
              temperature,
              maxOutputTokens: maxTokens,
            },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        return text || null;
      }

      const openAiUrl =
        this.provider === 'groq'
          ? 'https://api.groq.com/openai/v1/chat/completions'
          : 'https://openrouter.ai/api/v1/chat/completions';
      const apiKey =
        this.provider === 'groq' ? env.GROQ_API_KEY : env.OPENROUTER_API_KEY;

      if (!apiKey) return null;

      const res = await fetch(openAiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: 'system', content: input.systemPrompt },
            { role: 'user', content: input.userPrompt },
          ],
          temperature,
          max_tokens: maxTokens,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) return null;
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = json.choices?.[0]?.message?.content?.trim();
      return text || null;
    } catch {
      return null;
    }
  }
}
