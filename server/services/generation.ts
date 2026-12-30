import { GoogleGenAI } from '@google/genai';
import {
  safeCleanLetterBody,
  type InternalTaskType,
  type TaskIntent,
} from '../../src/lib/assistantEngine.ts';
import {
  GENERATION_MODEL_CHAIN,
  getGeminiApiKey,
  getPerModelTimeoutMs,
  resolveThinkingLevel,
  type ThinkingLevelOption,
} from '../config.ts';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

export function getGenAIClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('MISSING_API_KEY');
  }
  if (cachedClient && cachedApiKey === apiKey) {
    return cachedClient;
  }
  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedApiKey = apiKey;
  return cachedClient;
}

function createTimeoutError(label: string, ms: number): Error {
  const err = new Error(`TIMEOUT:${label}:${ms}ms`);
  (err as Error & { code?: string }).code = 'ETIMEDOUT';
  return err;
}

export function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: unknown;
    steps?: Array<{ content?: Array<{ text?: unknown }> }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim().length > 0) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.steps)) {
    const parts: string[] = [];
    for (const step of obj.steps) {
      if (!Array.isArray(step?.content)) continue;
      for (const c of step.content) {
        if (typeof c?.text === 'string' && c.text.trim()) {
          parts.push(c.text.trim());
        }
      }
    }
    if (parts.length > 0) return parts.join('\n').trim();
  }
  return '';
}

/**
 * Executes the configured GENERATION_MODEL_CHAIN (primary → fast → fallback).
 * Aborts the underlying Gemini HTTP request via AbortSignal when either the per-model
 * timeout, the total request deadline, or the client abort signal fires.
 */
export async function generateWithFallbackChain(
  ai: GoogleGenAI,
  input: string,
  systemInstruction: string,
  desiredThinking: ThinkingLevelOption,
  opts: {
    requestId: string;
    deadlineAt: number;
    isAborted: () => boolean;
    parentSignal?: AbortSignal;
  },
): Promise<{ text: string; modelUsed: string }> {
  let lastError: unknown = null;

  for (let attemptIndex = 0; attemptIndex < GENERATION_MODEL_CHAIN.length; attemptIndex++) {
    const model = GENERATION_MODEL_CHAIN[attemptIndex];
    if (opts.isAborted() || opts.parentSignal?.aborted) {
      throw new Error('CLIENT_ABORTED');
    }

    const remainingMs = opts.deadlineAt - Date.now();
    if (remainingMs <= 1500) {
      throw createTimeoutError(`DEADLINE_EXCEEDED:${opts.requestId}`, remainingMs);
    }

    const level = resolveThinkingLevel(model, desiredThinking, attemptIndex);
    const modelTimeoutMs = getPerModelTimeoutMs(model, level);
    const perAttemptMs = Math.min(modelTimeoutMs, remainingMs);
    const t0 = Date.now();
    const controller = new AbortController();
    let timedOut = false;

    const onParentAbort = () => {
      controller.abort(new Error('CLIENT_ABORTED'));
    };
    if (opts.parentSignal) {
      opts.parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(createTimeoutError(model, perAttemptMs));
    }, perAttemptMs);

    try {
      console.log(
        `[ai-call] req=${opts.requestId} model=${model} thinking=${level} timeoutMs=${perAttemptMs}`,
      );
      const interaction = await ai.interactions.create(
        {
          model,
          input,
          system_instruction: systemInstruction,
          store: false,
          generation_config: {
            thinking_level: level,
          },
        },
        {
          signal: controller.signal,
          timeout_ms: perAttemptMs,
        },
      );
      const text = extractInteractionText(interaction);
      const elapsed = Date.now() - t0;
      if (text) {
        console.log(
          `[ai-ok] req=${opts.requestId} model=${model} elapsedMs=${elapsed} chars=${text.length}`,
        );
        return { text, modelUsed: model };
      }
      console.warn(
        `[ai-empty] req=${opts.requestId} model=${model} elapsedMs=${elapsed}`,
      );
      lastError = new Error(`EMPTY_RESPONSE:${model}`);
    } catch (err) {
      const elapsed = Date.now() - t0;
      if (opts.isAborted() || opts.parentSignal?.aborted) {
        throw new Error('CLIENT_ABORTED');
      }
      if (timedOut) {
        lastError = createTimeoutError(model, perAttemptMs);
      } else {
        lastError = err;
      }

      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 0;

      // Stop immediately on invalid API key (401/403) since fallback models use the same key
      if (status === 401 || status === 403) {
        throw err;
      }

      console.warn(
        `[ai-fallback] req=${opts.requestId} model=${model} thinking=${level} elapsedMs=${elapsed} failed, trying next:`,
        lastError instanceof Error ? lastError.message : String(lastError),
      );
    } finally {
      clearTimeout(timer);
      if (opts.parentSignal) {
        opts.parentSignal.removeEventListener('abort', onParentAbort);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('ALL_MODELS_FAILED');
}

export function parseModelResponse(
  rawReply: string,
  intent: TaskIntent,
  internalTask?: InternalTaskType,
): {
  body: string;
  summary: string;
  isGeneralQuestion: boolean;
} {
  const trimmed = rawReply.trim();
  const isQuestionLike =
    intent === 'question' ||
    internalTask === 'general_chat' ||
    internalTask === 'administrative_qa' ||
    internalTask === 'cliche_search' ||
    internalTask === 'clarification_needed' ||
    /^\[إجابة عامة\]\s*:/i.test(trimmed);

  if (isQuestionLike) {
    let cleanAnswer = trimmed.replace(/^\[إجابة عامة\]\s*:\s*/i, '').trim();
    const bodyMatch = cleanAnswer.match(/\[المتن\]\s*:\s*([\s\S]*)$/i);
    if (bodyMatch) {
      cleanAnswer = bodyMatch[1].trim();
    } else {
      cleanAnswer = cleanAnswer.replace(/\[المختصر\]\s*:\s*([\s\S]*?)(?=\n\n|$)/i, '').trim();
    }
    return {
      body: cleanAnswer || trimmed,
      summary: '',
      isGeneralQuestion: true,
    };
  }

  let rawSummary = '';
  let rawBody = trimmed;

  const summaryMatch = trimmed.match(/\[المختصر\]\s*:\s*([\s\S]*?)(?=\[المتن\]\s*:|$)/i);
  const bodyMatch = trimmed.match(/\[المتن\]\s*:\s*([\s\S]*)$/i);

  if (summaryMatch && bodyMatch) {
    rawSummary = summaryMatch[1].trim();
    rawBody = bodyMatch[1].trim();
  } else if (bodyMatch) {
    rawBody = bodyMatch[1].trim();
  } else if (summaryMatch && !bodyMatch) {
    rawSummary = summaryMatch[1].trim();
    rawBody = trimmed.replace(summaryMatch[0], '').trim();
  }

  const cleanedBody =
    intent === 'fix'
      ? rawBody.replace(/\*\*/g, '').replace(/^\[?(المتن|النص المصحح|النص)\]?\s*:\s*/i, '').trim()
      : safeCleanLetterBody(rawBody);

  return {
    body: cleanedBody || rawBody.trim(),
    summary: rawSummary,
    isGeneralQuestion: false,
  };
}
