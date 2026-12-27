import type { LlmClient } from './llmClient.js';

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
}

export interface ModerationService {
  moderate(text: string): Promise<ModerationResult>;
}

const ABUSIVE_PATTERNS: RegExp[] = [
  /\b(fuck|f\*+k|fck|motherfucker|shit|bitch|b1tch|asshole|bastard|cunt|dickhead|slut|whore)\b/i,
  /\b(nigger|nigga|faggot|retard|chutiya|madarchod|bhenchod|bhosdike|randi|gandu|harami)\b/i,
  /\b(kill yourself|kys|go die|i will kill you|rape)\b/i,
];

function normalizeForScan(text: string): string {
  return text
    .toLowerCase()
    .replace(/[@$!|1304]/g, (ch) => {
      const map: Record<string, string> = {
        '@': 'a',
        '$': 's',
        '!': 'i',
        '|': 'i',
        '1': 'i',
        '3': 'e',
        '0': 'o',
        '4': 'a',
      };
      return map[ch] ?? ch;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export class HybridModerationService implements ModerationService {
  constructor(private readonly llmClient: LlmClient) {}

  async moderate(text: string): Promise<ModerationResult> {
    const normalized = normalizeForScan(text);
    for (const pattern of ABUSIVE_PATTERNS) {
      if (pattern.test(text) || pattern.test(normalized)) {
        return {
          allowed: false,
          reason: 'Message contains abusive or harassing language',
        };
      }
    }

    if (this.llmClient.isConfigured()) {
      const raw = await this.llmClient.generateText({
        systemPrompt:
          'You are a strict live cricket fan-chat moderator. Reply ONLY with compact JSON: {"allowed":true} or {"allowed":false,"reason":"short reason"}. Block hate speech, slurs, harassment, threats, sexual abuse, or severe profanity. Allow normal cricket banter like "What a shot!", "Out!", "Terrible bowling!".',
        userPrompt: `Message: ${JSON.stringify(text)}`,
        maxTokens: 60,
        temperature: 0,
        timeoutMs: 2500,
      });

      if (raw) {
        try {
          const jsonMatch = /\{[\s\S]*\}/.exec(raw);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]) as {
              allowed?: boolean;
              reason?: string;
            };
            if (parsed.allowed === false) {
              return {
                allowed: false,
                reason: parsed.reason || 'Message flagged by AI moderation',
              };
            }
          }
        } catch {
          // Ignore malformed LLM response; Stage 1 rules already cleared severe abuse.
        }
      }
    }

    return { allowed: true };
  }
}
