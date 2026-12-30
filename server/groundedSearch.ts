import type { GoogleGenAI } from '@google/genai';
import { abortError, boundedEnvInt, withAbortableTimeout } from './requestControl.ts';

let quotaCooldownUntil = 0;

export function isQuotaExceededError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /\b(429|RESOURCE_EXHAUSTED)\b|exceeded your current quota|rate.?limit/i.test(message)
    || Number((error as { status?: unknown })?.status) === 429;
}

export function isQuotaInCooldown(): boolean { return Date.now() < quotaCooldownUntil; }
export function getQuotaCooldownUntil(): number { return isQuotaInCooldown() ? quotaCooldownUntil : 0; }

export function formatCooldownMessage(lang: 'vi' | 'en'): string {
  const minutes = Math.max(1, Math.ceil((quotaCooldownUntil - Date.now()) / 60_000));
  return lang === 'vi'
    ? `Hạn mức AI tạm thời hết. Đang dùng dữ liệu tham khảo; hệ thống tự thử lại sau khoảng ${minutes} phút.`
    : `AI quota is temporarily exhausted. Showing reference data; retry is available in about ${minutes} minutes.`;
}

export function formatGeminiUserError(error: unknown, lang: 'vi' | 'en'): string {
  if (isQuotaExceededError(error)) return lang === 'vi' ? 'Hạn mức AI tạm thời hết. Vui lòng thử lại sau.' : 'AI quota is temporarily exhausted. Please retry later.';
  const message = error instanceof Error ? error.message : String(error);
  if (/timeout|timed?\s*out|etimedout|aborted/i.test(message)) return lang === 'vi'
    ? 'Yêu cầu AI quá thời gian chờ. Vui lòng thử lại hoặc dùng dữ liệu nội bộ.'
    : 'The AI request timed out. Retry or use local data.';
  return lang === 'vi' ? 'Dịch vụ AI tạm thời chưa sẵn sàng. Vui lòng thử lại sau.' : 'The AI service is temporarily unavailable. Please retry later.';
}

export async function runGroundedSearchWithFallback(
  ai: GoogleGenAI,
  params: { systemInstruction: string; input: string; bypassCooldown?: boolean; signal?: AbortSignal },
) {
  // Explicit refresh bypasses cached results, but cannot bypass a provider quota
  // cooldown. This prevents every employee from repeatedly hitting a 429.
  if (isQuotaInCooldown()) throw new Error('429 RESOURCE_EXHAUSTED: cooldown active');
  const totalMs = boundedEnvInt('AI_SEARCH_TOTAL_TIMEOUT_MS', 24_000, 5000, 60_000);
  const primaryMs = boundedEnvInt('AI_SEARCH_PRIMARY_TIMEOUT_MS', 14_000, 2000, 45_000);
  const fallbackMs = boundedEnvInt('AI_SEARCH_FALLBACK_TIMEOUT_MS', 10_000, 2000, 30_000);
  const models = [...new Set([
    process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    process.env.GEMINI_SEARCH_FALLBACK_MODEL || 'gemini-helium',
  ])];
  const deadline = Date.now() + totalMs;
  let lastError: unknown = new Error('AI search timeout.');
  for (let index = 0; index < models.length; index += 1) {
    if (params.signal?.aborted) throw params.signal.reason || abortError();
    const remaining = deadline - Date.now();
    if (remaining < 1000) break;
    const timeout = Math.min(index === 0 ? primaryMs : fallbackMs, remaining);
    const model = models[index];
    try {
      const interaction = await withAbortableTimeout((signal) => ai.interactions.create({
        model,
        system_instruction: params.systemInstruction,
        input: params.input,
        tools: [{ type: 'google_search' }],
        generation_config: { thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low' },
        store: false,
      }, { signal, timeout, maxRetries: 0 }), timeout, model, params.signal);
      if (!interaction.output_text?.trim()) throw new Error('503 Empty AI search output.');
      quotaCooldownUntil = 0;
      return { interaction, model };
    } catch (error) {
      if (params.signal?.aborted) throw params.signal.reason || abortError();
      lastError = error;
      if (isQuotaExceededError(error)) {
        quotaCooldownUntil = Date.now() + 10 * 60_000;
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (!/timeout|abort|\b(404|400|500|502|503|504|not found|unsupported|overloaded|unavailable)\b/i.test(message)) throw error;
    }
  }
  throw lastError;
}
