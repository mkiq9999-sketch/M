import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_NAMES,
  EXAMPLES,
  PATTERNS,
} from './src/data/knowledgeBase.ts';
import {
  DATE_RULES,
  getBaghdadNow,
  resolveBaghdadDates,
} from './src/lib/baghdadTime.ts';
import {
  buildConciseSummary,
  buildPositionReportPromptBlock,
  buildPositionReportText,
  classifyIntent,
  detectPositionReportScope,
  hasPositionDetailMentions,
  resolvePositionReportDate,
  resolveStaffMentions,
  retrieveTemplatesForRequest,
  safeCleanLetterBody,
  sanitizeForbiddenDispatchPhrases,
  verifyAssistantOutput,
  type TaskIntent,
} from './src/lib/assistantEngine.ts';
import { RULES, STYLE_RULES } from './src/lib/retrieval.ts';
import {
  proofreadArabicOutput,
  proofreadGeneratedLetter,
} from './src/lib/arabicProofreader.ts';
import crypto from 'crypto';
import type { MemoryStore } from './src/types.ts';
import {
  AI_MODELS,
  AUTH_LIMITS,
  BODY_LIMITS,
  GENERATION_MODEL_CHAIN,
  REQUEST_TIMEOUTS,
  getGeminiApiKey,
  getTrustProxyHops,
  resolveThinkingLevel,
  type ThinkingLevelOption,
} from './server/config.ts';
import { securityHeadersMiddleware } from './server/middleware.ts';
import {
  bootstrapInitialOwnerFromEnv,
  createSession,
  getBearerToken,
  hashPassword,
  loadAuthSettings,
  loadUsers,
  requireAuthIfLocked,
  requireOwner,
  revokeSession,
  saveAuthSettings,
  saveUsers,
  toPublicUser,
  validateUsername,
  verifyPassword,
  verifySessionFromReq,
  type StoredUser,
  type UserRole,
} from './server/auth.ts';
import {
  createGeneratedLetterId,
  createTemplateId,
  loadGeneratedLetters,
  loadTemplatesStore,
  sanitizeTemplateFields,
  saveGeneratedLetters,
  saveTemplatesStore,
} from './server/templatesStore.ts';
import {
  createVehicleId,
  loadVehicles,
  normalizeVehiclePlate,
  saveVehicles,
} from './server/vehiclesStore.ts';
import type { DynamicBookTemplate, GeneratedLetterRecord, VehicleRecord } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

bootstrapInitialOwnerFromEnv();

const app = express();
app.set('trust proxy', getTrustProxyHops());
app.use(securityHeadersMiddleware);

// Large payload route (25 MB) strictly scoped to file uploads
const uploadJsonParser = express.json({ limit: BODY_LIMITS.upload });
// Standard API payload limit (1 MB)
app.use((req, res, next) => {
  if (req.path === '/api/upload') {
    next();
    return;
  }
  express.json({ limit: BODY_LIMITS.standard })(req, res, next);
});

interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface GenerateRequestBody {
  system?: unknown;
  content?: unknown;
  userRequest?: unknown;
  history?: unknown;
  rawNames?: unknown;
  memory?: unknown;
  previousLetter?: unknown;
  quickAction?: unknown;
}

function getGenAIClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('MISSING_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`TIMEOUT:${label}:${ms}ms`);
      (err as Error & { code?: string }).code = 'ETIMEDOUT';
      reject(err);
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: unknown;
    steps?: Array<{ content?: Array<{ text?: unknown }> }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim().length > 0) {
    return obj.output_text.trim();
  }
  // Safe fallback if SDK returned text inside steps instead of output_text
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

async function generateWithFallbackChain(
  ai: GoogleGenAI,
  input: string,
  systemInstruction: string,
  desiredThinking: ThinkingLevelOption,
  opts: {
    requestId: string;
    deadlineAt: number;
    isAborted: () => boolean;
  },
): Promise<{ text: string; modelUsed: string }> {
  let lastError: unknown = null;
  for (const model of GENERATION_MODEL_CHAIN) {
    if (opts.isAborted()) {
      throw new Error('CLIENT_ABORTED');
    }
    const remainingMs = opts.deadlineAt - Date.now();
    if (remainingMs <= 1500) {
      const err = new Error(`TIMEOUT:DEADLINE_EXCEEDED:${opts.requestId}`);
      (err as Error & { code?: string }).code = 'ETIMEDOUT';
      throw err;
    }
    const perAttemptMs = Math.min(REQUEST_TIMEOUTS.perModelMs, remainingMs);
    const level = resolveThinkingLevel(model, desiredThinking);
    const t0 = Date.now();
    try {
      console.log(
        `[ai-call] req=${opts.requestId} model=${model} thinking=${level} timeoutMs=${perAttemptMs}`,
      );
      const interaction = await withTimeout(
        ai.interactions.create({
          model,
          input,
          system_instruction: systemInstruction,
          store: false,
          generation_config: {
            thinking_level: level,
          },
        }),
        perAttemptMs,
        model,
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
      lastError = err;
      const elapsed = Date.now() - t0;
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
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('ALL_MODELS_FAILED');
}

function sanitizeHistory(raw: unknown): HistoryMessage[] {
  if (!Array.isArray(raw)) return [];
  const valid: HistoryMessage[] = [];
  for (const item of raw.slice(-16)) {
    if (
      item &&
      typeof item === 'object' &&
      (item.role === 'user' || item.role === 'assistant') &&
      typeof item.content === 'string' &&
      item.content.trim().length > 0
    ) {
      valid.push({
        role: item.role,
        content: item.content.slice(0, 12000),
      });
    }
  }
  return valid;
}

function sanitizeMemory(raw: unknown): MemoryStore {
  if (!raw || typeof raw !== 'object') return { corrections: [], rules: [] };
  const obj = raw as Partial<MemoryStore>;
  const rules = Array.isArray(obj.rules)
    ? obj.rules
        .filter((r) => r && typeof r === 'object' && (r.status ?? 'active') === 'active')
        .slice(-60)
    : [];
  return {
    corrections: Array.isArray(obj.corrections) ? obj.corrections.slice(-60) : [],
    rules,
  };
}

function extractUserRequest(rawUserRequest: unknown, content: string): string {
  if (typeof rawUserRequest === 'string' && rawUserRequest.trim().length > 0) {
    return rawUserRequest.trim();
  }
  const marker = 'طلب المستخدم الحالي:';
  const idx = content.lastIndexOf(marker);
  if (idx !== -1) {
    return content.slice(idx + marker.length).trim();
  }
  return content.trim();
}

function getPreviousAssistantLetter(
  rawPreviousLetter: unknown,
  history: HistoryMessage[],
): string {
  if (typeof rawPreviousLetter === 'string' && rawPreviousLetter.trim().length > 20) {
    return rawPreviousLetter.trim();
  }
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === 'assistant' && history[i].content.trim().length > 20) {
      return history[i].content.trim();
    }
  }
  return '';
}

function buildIntentInstructions(intent: TaskIntent): string {
  if (intent === 'question') {
    return `
المهمة المحددة لهذا الطلب: سؤال أو استفسار عام.
- أجب مباشرة بوضوح واختصار وموضوعية دون تحويل الإجابة إلى كتاب رسمي.
- لا تستخدم ترويسة أو قوالب الكتب.
- ابدأ إجابتك مباشرة بالوسم:
[إجابة عامة]:
ثم نص الإجابة.
`.trim();
  }

  if (intent === 'fix') {
    return `
المهمة المحددة لهذا الطلب: تصحيح إملائي ونحوي وترقيمي تلقائي فقط.
قواعد صارمة:
- صحّح الأخطاء الإملائية (الهمزات، التاء المربوطة/الهاء، الألف المقصورة/الياء، الكلمات المتلاصقة أو المنفصلة، أخطاء الإملاء الصوتي الواضحة مثل الضاد والظاء أو باء الجر المتصلة بال التعريف) وعلامات الترقيم والنحو ومطابقة التذكير والتأنيث والعدد والمعدود فقط، مع إضافة الحركات الضرورية فقط مثل تنوين الفتح (بناءً، نظراً، أيضاً، جداً) دون إفراط.
- حافظ على المعنى الأصلي وترتيب الجمل والأسماء والأرقام والتواريخ والمبالغ والمختصرات (ق.ظ / ب.ظ) بالكامل.
- يُمنع منعاً باتاً إعادة صياغة الجمل السليمة أو تحويل النص إلى قالب كتاب إداري جديد.
- يُمنع منعاً باتاً حذف أي معلومة أو إضافة أي معلومة أو عبارة أو تاريخ أو رقم لم يكتبه المستخدم.
- أخرج النتيجة حصراً بالصيغة:
[المختصر]:
تصحيح إملائي ونحوي وترقيمي للنص مع الحفاظ على المعنى الأصلي.

[المتن]:
(النص كاملاً بعد التصحيح فقط، دون أي تعليق أو شرح أو قائمة تعديلات أو عبارة "النص المصحح")
`.trim();
  }

  if (intent === 'refine') {
    return `
المهمة المحددة لهذا الطلب: تحسين صياغة كتاب إداري مع الحفاظ التام على جميع التفاصيل.
قواعد صارمة:
- حسّن الأسلوب الإداري والرسمي والدقة اللغوية والنحوية والترقيم مع استخدام الحركات الضرورية فقط عند الحاجة (مثل تنوين الفتح) دون تشكيل كامل الكلمات.
- حافظ على جميع الأسماء الكاملة، والأرقام الوظيفية المعتمدة، والتواريخ، والمدد، والمبالغ، والجهات، والأسباب كما وردت دون حذف أو اختراع أي معلومة.
- التزم بالصيغة الموحدة للأسماء: الصفة (الاسم الكامل / الرقم الوظيفي (الرقم)).
- أخرج النتيجة حصراً بالصيغة:
[المختصر]:
(خلاصة قصيرة جداً من سطر واحد لموضوع النص)

[المتن]:
(متن الكتاب كاملاً بعد تحسين الصياغة، دون ترويسة مؤسسة أو عنوان أو إلى/م أو توقيع)
`.trim();
  }

  if (intent === 'followup') {
    return `
المهمة المحددة لهذا الطلب: تعديل كتاب سابق وإعادة كتابته كاملاً بعد التعديل.
قواعد صارمة:
- اقرأ الكتاب السابق بدقة، وطبّق التعديل المطلوب فقط مع الحفاظ على جميع المعلومات الأخرى في الكتاب السابق (الأسماء الكاملة، الأرقام الوظيفية، المحافظة، الغرض، السائق/العجلة إن وُجدت، القالب المعتمد).
- أعد كتابة **متن الكتاب كاملاً** بعد تطبيق التعديل؛ يُمنع الاكتفاء بجملة تصف التعديل أو اختصار الكتاب.
- إذا تغيرت مدة الإيفاد أو تاريخه، حدّث تاريخ الذهاب وتاريخ العودة وفق المرجع الزمني المحسوب برمجياً أدناه.
- أخرج النتيجة حصراً بالصيغة:
[المختصر]:
(خلاصة قصيرة جداً من سطر واحد لموضوع الكتاب بعد التعديل)

[المتن]:
(متن الكتاب الكامل المحدّث، جاهزاً للنسخ مباشرة، دون ترويسة أو عنوان أو إلى/م أو توقيع)
`.trim();
  }

  // intent === 'write'
  return `
المهمة المحددة لهذا الطلب: إعداد كتاب إداري رسمي مكتمل وفق القوالب المعتمدة في قاعدة المعرفة.
قواعد إلزامية لا يجوز مخالفتها:
1. استند إلى القوالب والنماذج الرسمية المسترجعة أدناه وأكمل متن الكتاب وفق أسلوبها الرسمي وعباراتها المعتمدة — لا تؤلف سطراً مختصراً ولا تختصر الكتاب إلى ملخص عام، وحافظ على جميع التفاصيل التي ذكرها المستخدم (مثل سبب المباشرة أو الجهة المبلّغة أو الغرض أو المحافظة).
2. التزم حرفياً بـ «نتائج المطابقة الآلية الموثقة من دليل الموظفين المعتمد» أدناه:
   - اكتب الاسم الكامل كما هو موثق دون اختصار أو حذف أي جزء من الاسم.
   - اكتب الرقم الوظيفي دائماً بهذه الصيغة الموحدة:
     اللقب (الاسم الكامل / الرقم الوظيفي (الرقم))
     مثال: السيد (مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486))
     وعند التعداد:
     1- السيد (علي طالب موسى جاسم / الرقم الوظيفي (547)).
   - إذا كانت الصفة الوظيفية (السائق، القارئ، المصور، الشيخ، الدكتور، الحاج) مذكورة، احتفظ بها ولا تضع قبلها كلمة "السيد".
   - اسم خير الدين يُكتب حصراً: الشيخ الدكتور (خير الدين علي الهادي سليمان / الرقم الوظيفي (9342)) ما لم تُحدد صفة وظيفية أخرى.
   - يُمنع منعاً باتاً تخمين أي رقم وظيفي غير موجود أو استخدام رقم حالته (تحقق_الرقم_مكرر).
3. لا تخترع أي معلومة لم يذكرها المستخدم: لا مبلغ مالي، لا سبب/غرض، لا رقم كتاب، لا تاريخ، لا اسم سائق، لا نوع عجلة. إذا كان مبلغ الصرف/المكافأة غير مذكور ضع (…) مكانه.
4. في الإيفادات: التزم بالصيغة الرسمية:
   - ليوم واحد: «لمدة يوم واحد، والعودة في اليوم نفسه» مع ذكر اليوم والتاريخ.
   - لعدة أيام: «لمدة يومين والعودة بتاريخ (29/12/2026)» (المدة ثم والعودة بتاريخ (التاريخ) مباشرة دون اسم اليوم أو كلمة الموافق بعد بتاريخ).
   - السائق إن وُجد يُذكر آخر القائمة مع بيانات العجلة إن ذكرها المستخدم.
5. التزم التزاماً تاماً بالسلامة اللغوية والإملائية والنحوية وعلامات الترقيم، واستخدم الحركات الضرورية فقط مثل تنوين الفتح (بناءً، نظراً، إلحاقاً، أيضاً) دون تشكيل كل الكلمات.
6. أخرج النتيجة حصراً بالصيغة:
[المختصر]:
(خلاصة قصيرة جداً من سطر واحد أو سطرين لموضوع الكتاب)

[المتن]:
(متن الكتاب الإداري الرسمي كاملاً فقط، دون ترويسة مؤسسة، ودون عنوان أو موضوع، ودون عبارة إلى/م، ودون تحية خارجية، ودون خاتمة أو توقيع أو اسم مسؤول، جاهزاً للنسخ الفوري)
`.trim();
}

function buildProtectedTokensForGenerate(
  userRequest: string,
  staffReport: ReturnType<typeof resolveStaffMentions>,
  dateReport: ReturnType<typeof resolveBaghdadDates>,
): string[] {
  const protectedSet = new Set<string>(['ق.ظ', 'ب.ظ']);

  for (const m of staffReport.matches) {
    if (m.matched?.name) protectedSet.add(m.matched.name);
    if (m.matched?.employeeId) protectedSet.add(m.matched.employeeId);
    if (m.formattedInline) protectedSet.add(m.formattedInline);
    if (m.queryPhrase && m.queryPhrase.trim().length >= 3) {
      protectedSet.add(m.queryPhrase.trim());
    }
  }

  for (const expr of dateReport.expressions) {
    if (expr.dateFormatted) protectedSet.add(expr.dateFormatted);
    if (expr.weekdayName) protectedSet.add(expr.weekdayName);
    if (expr.rangeStart?.dateFormatted) protectedSet.add(expr.rangeStart.dateFormatted);
    if (expr.rangeStart?.weekdayName) protectedSet.add(expr.rangeStart.weekdayName);
    if (expr.rangeEnd?.dateFormatted) protectedSet.add(expr.rangeEnd.dateFormatted);
    if (expr.rangeEnd?.weekdayName) protectedSet.add(expr.rangeEnd.weekdayName);
  }

  if (dateReport.dispatch) {
    if (dateReport.dispatch.departure?.dateFormatted) {
      protectedSet.add(dateReport.dispatch.departure.dateFormatted);
    }
    if (dateReport.dispatch.departure?.weekdayName) {
      protectedSet.add(dateReport.dispatch.departure.weekdayName);
    }
    if (dateReport.dispatch.returnDate?.dateFormatted) {
      protectedSet.add(dateReport.dispatch.returnDate.dateFormatted);
    }
    if (dateReport.dispatch.returnDate?.weekdayName) {
      protectedSet.add(dateReport.dispatch.returnDate.weekdayName);
    }
    if (dateReport.dispatch.requiredWording) {
      protectedSet.add(dateReport.dispatch.requiredWording);
    }
  }

  // Protect explicit numeric/code tokens inside parentheses in user request (book numbers, plate numbers, amounts)
  const parenMatches = userRequest.matchAll(/\(([^()\n]{1,60})\)/g);
  for (const pm of parenMatches) {
    const inner = pm[1]?.trim();
    if (inner && /[\d\u0660-\u0669]/.test(inner)) {
      protectedSet.add(inner);
    }
  }

  return Array.from(protectedSet);
}

function parseModelResponse(rawReply: string, intent: TaskIntent): {
  body: string;
  summary: string;
  isGeneralQuestion: boolean;
} {
  const trimmed = rawReply.trim();

  if (intent === 'question' || /^\[إجابة عامة\]\s*:/i.test(trimmed)) {
    return {
      body: trimmed.replace(/^\[إجابة عامة\]\s*:\s*/i, '').trim(),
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
    // Only summary tag matched — remove the summary line carefully instead of keeping it inside body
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

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    modelsConfigured: Boolean(AI_MODELS.primary),
    hasApiKey: Boolean(getGeminiApiKey()),
  });
});

app.get('/api/time', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const now = getBaghdadNow(new Date());
  res.json({
    now,
    serverEpochMs: Date.now(),
  });
});

// ─────────────────────────────────────────────────────────────────
// Access & Security Routes (scrypt + salt, Bearer sessions, roles)
// ─────────────────────────────────────────────────────────────────
app.get('/api/auth/status', (req, res) => {
  const settings = loadAuthSettings();
  const users = loadUsers();
  const session = verifySessionFromReq(req);
  res.json({
    lockEnabled: settings.lockEnabled,
    hasOwner: users.some((u) => u.role === 'owner'),
    authenticated: Boolean(session),
    user: session
      ? { id: session.userId, username: session.username, role: session.role }
      : null,
    allowedSyncEmails: session?.role === 'owner' || !settings.lockEnabled
      ? settings.allowedSyncEmails
      : [],
    limits: {
      minUsernameLen: AUTH_LIMITS.minUsernameLen,
      minOwnerPinLen: AUTH_LIMITS.minOwnerPinLen,
      minOwnerInitialPasswordLen: AUTH_LIMITS.minOwnerInitialPasswordLen,
      minStandardPasswordLen: AUTH_LIMITS.minStandardPasswordLen,
    },
  });
});

app.post('/api/auth/setup-owner', (req, res) => {
  const users = loadUsers();
  if (users.some((u) => u.role === 'owner')) {
    res.status(409).json({ error: 'تم إعداد حساب المالك مسبقاً.' });
    return;
  }

  const body = (req.body ?? {}) as {
    username?: unknown;
    password?: unknown;
    ownerEmail?: unknown;
    enableLock?: unknown;
  };
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const ownerEmail = typeof body.ownerEmail === 'string' ? body.ownerEmail.trim() : '';

  const uErr = validateUsername(username);
  if (uErr) {
    res.status(400).json({ error: uErr });
    return;
  }
  if (password.length < AUTH_LIMITS.minOwnerInitialPasswordLen) {
    res.status(400).json({
      error: `كلمة مرور المالك الأولية يجب أن لا تقل عن ${AUTH_LIMITS.minOwnerInitialPasswordLen} حرفاً.`,
    });
    return;
  }

  const { salt, passwordHash } = hashPassword(password);
  const owner: StoredUser = {
    id: 'u_owner_' + crypto.randomBytes(6).toString('hex'),
    username,
    role: 'owner',
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  saveUsers([...users, owner]);
  const settings = loadAuthSettings();
  saveAuthSettings({
    lockEnabled: Boolean(body.enableLock),
    ownerEmail,
    allowedSyncEmails: ownerEmail
      ? Array.from(new Set([...settings.allowedSyncEmails, ownerEmail]))
      : settings.allowedSyncEmails,
  });

  const token = createSession(owner);
  res.status(201).json({
    token,
    user: toPublicUser(owner),
    lockEnabled: Boolean(body.enableLock),
  });
});

app.post('/api/auth/login', (req, res) => {
  const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: 'أدخل اسم المستخدم وكلمة المرور أو الرمز.' });
    return;
  }

  const users = loadUsers();
  const matched = users.find(
    (u) => u.username.toLowerCase() === username.toLowerCase(),
  );
  if (!matched || !verifyPassword(password, matched.salt, matched.passwordHash)) {
    res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    return;
  }

  const token = createSession(matched);
  res.json({ token, user: toPublicUser(matched) });
});

app.post('/api/auth/logout', (req, res) => {
  const token = getBearerToken(req);
  if (token) revokeSession(token);
  res.json({ ok: true });
});

app.get('/api/auth/users', requireOwner, (_req, res) => {
  res.json({ users: loadUsers().map(toPublicUser) });
});

app.post('/api/auth/users', requireOwner, (req, res) => {
  const body = (req.body ?? {}) as {
    username?: unknown;
    password?: unknown;
    role?: unknown;
  };
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const role: UserRole = body.role === 'owner' ? 'owner' : 'standard';

  const uErr = validateUsername(username);
  if (uErr) {
    res.status(400).json({ error: uErr });
    return;
  }

  const minLen =
    role === 'owner'
      ? AUTH_LIMITS.minOwnerPinLen
      : AUTH_LIMITS.minStandardPasswordLen;
  if (password.length < minLen) {
    res.status(400).json({
      error:
        role === 'owner'
          ? `رمز المالك يجب أن لا يقل عن ${minLen} أحرف أو أرقام.`
          : `كلمة مرور المستخدم يجب أن لا تقل عن ${minLen} أحرف.`,
    });
    return;
  }

  const users = loadUsers();
  if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    res.status(409).json({ error: 'اسم المستخدم موجود مسبقاً.' });
    return;
  }

  const { salt, passwordHash } = hashPassword(password);
  const created: StoredUser = {
    id: 'u_' + crypto.randomBytes(6).toString('hex'),
    username,
    role,
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  saveUsers([...users, created]);
  res.status(201).json({ user: toPublicUser(created) });
});

app.delete('/api/auth/users/:id', requireOwner, (req, res) => {
  const targetId = String(req.params.id || '');
  const users = loadUsers();
  const target = users.find((u) => u.id === targetId);
  if (!target) {
    res.status(404).json({ error: 'المستخدم غير موجود.' });
    return;
  }
  const remaining = users.filter((u) => u.id !== targetId);
  if (target.role === 'owner' && !remaining.some((u) => u.role === 'owner')) {
    res.status(400).json({ error: 'لا يمكن حذف آخر حساب مالك.' });
    return;
  }
  saveUsers(remaining);
  res.json({ ok: true });
});

app.put('/api/auth/settings', requireOwner, (req, res) => {
  const body = (req.body ?? {}) as {
    lockEnabled?: unknown;
    allowedSyncEmails?: unknown;
  };
  const current = loadAuthSettings();
  const users = loadUsers();
  const nextLockEnabled =
    typeof body.lockEnabled === 'boolean' ? body.lockEnabled : current.lockEnabled;

  if (nextLockEnabled && !users.some((u) => u.role === 'owner')) {
    res.status(400).json({
      error: 'أنشئ حساب المالك أولاً قبل تفعيل القفل.',
    });
    return;
  }

  const nextEmails = Array.isArray(body.allowedSyncEmails)
    ? body.allowedSyncEmails
        .filter((e): e is string => typeof e === 'string')
        .map((e) => e.trim())
        .filter((e) => e.length > 0 && e.includes('@'))
        .slice(0, 20)
    : current.allowedSyncEmails;

  const updated = {
    ...current,
    lockEnabled: nextLockEnabled,
    allowedSyncEmails: nextEmails,
  };
  saveAuthSettings(updated);
  res.json({ settings: updated });
});

// 25 MB upload route for large reference text files
app.post('/api/upload', uploadJsonParser, requireAuthIfLocked, (req, res) => {
  const body = (req.body ?? {}) as { filename?: unknown; content?: unknown };
  const filename = typeof body.filename === 'string' ? body.filename.slice(0, 180) : 'reference.txt';
  const content = typeof body.content === 'string' ? body.content : '';
  if (!content.trim()) {
    res.status(400).json({ error: 'محتوى الملف فارغ.' });
    return;
  }
  res.json({
    ok: true,
    filename,
    chars: content.length,
    preview: content.slice(0, 200),
  });
});

// ─────────────────────────────────────────────────────────────────
// Dynamic Book Templates & Generated Letters Store Routes
// ─────────────────────────────────────────────────────────────────
function getRequestAuthInfo(req: express.Request): {
  lockEnabled: boolean;
  userId: string | null;
  role: UserRole | null;
} {
  const settings = loadAuthSettings();
  const session = verifySessionFromReq(req);
  return {
    lockEnabled: settings.lockEnabled,
    userId: session?.userId ?? null,
    role: session?.role ?? null,
  };
}

function canMutateResource(
  auth: { lockEnabled: boolean; userId: string | null; role: UserRole | null },
  ownerUserId?: string,
): boolean {
  if (!auth.lockEnabled) return true;
  if (!auth.userId) return false;
  if (auth.role === 'owner') return true;
  return Boolean(ownerUserId && ownerUserId === auth.userId);
}

app.get('/api/book-templates', requireAuthIfLocked, (_req, res) => {
  const store = loadTemplatesStore();
  res.json(store);
});

app.post('/api/book-templates', requireAuthIfLocked, (req, res) => {
  try {
    const auth = getRequestAuthInfo(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 140) : '';
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '';
    const bodyTemplate = typeof body.bodyTemplate === 'string' ? body.bodyTemplate.trim() : '';

    if (!name || !category || !bodyTemplate) {
      res.status(400).json({ error: 'اسم القالب والتصنيف ونص الكليشة حقول مطلوبة.' });
      return;
    }
    if (bodyTemplate.length > 25000) {
      res.status(400).json({ error: 'نص الكليشة يتجاوز الحد المسموح.' });
      return;
    }

    const fields = sanitizeTemplateFields(body.fields);
    const now = new Date().toISOString();
    const created: DynamicBookTemplate = {
      id: createTemplateId(),
      name,
      category,
      description,
      bodyTemplate,
      fields,
      isActive: body.isActive === undefined ? true : Boolean(body.isActive),
      isFavorite: Boolean(body.isFavorite),
      isSample: Boolean(body.isSample),
      createdAt: now,
      updatedAt: now,
      createdBy: auth.userId ?? undefined,
    };

    const store = loadTemplatesStore();
    saveTemplatesStore({
      categories: [...store.categories, category],
      templates: [created, ...store.templates],
    });
    res.status(201).json({ template: created, categories: loadTemplatesStore().categories });
  } catch (err) {
    console.error('[book-templates POST error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر حفظ القالب الجديد.' });
  }
});

app.put('/api/book-templates/:id', requireAuthIfLocked, (req, res) => {
  try {
    const auth = getRequestAuthInfo(req);
    const id = String(req.params.id || '');
    const store = loadTemplatesStore();
    const idx = store.templates.findIndex((t) => t.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'القالب غير موجود.' });
      return;
    }
    const existing = store.templates[idx];
    if (!canMutateResource(auth, existing.createdBy)) {
      res.status(403).json({ error: 'ليست لديك صلاحية تعديل هذا القالب.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 140) : existing.name;
    const category =
      typeof body.category === 'string' && body.category.trim()
        ? body.category.trim().slice(0, 80)
        : existing.category;
    const description =
      typeof body.description === 'string'
        ? body.description.trim().slice(0, 400)
        : existing.description;
    const bodyTemplate =
      typeof body.bodyTemplate === 'string' ? body.bodyTemplate.trim() : existing.bodyTemplate;

    if (!name || !category || !bodyTemplate) {
      res.status(400).json({ error: 'اسم القالب والتصنيف ونص الكليشة حقول مطلوبة.' });
      return;
    }

    const updated: DynamicBookTemplate = {
      ...existing,
      name,
      category,
      description,
      bodyTemplate,
      fields: body.fields !== undefined ? sanitizeTemplateFields(body.fields) : existing.fields,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
      isFavorite: body.isFavorite !== undefined ? Boolean(body.isFavorite) : existing.isFavorite,
      isSample: body.isSample !== undefined ? Boolean(body.isSample) : existing.isSample,
      updatedAt: new Date().toISOString(),
    };

    const nextTemplates = store.templates.slice();
    nextTemplates[idx] = updated;
    saveTemplatesStore({ categories: [...store.categories, category], templates: nextTemplates });
    res.json({ template: updated, categories: loadTemplatesStore().categories });
  } catch (err) {
    console.error('[book-templates PUT error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر تحديث القالب.' });
  }
});

app.delete('/api/book-templates/:id', requireAuthIfLocked, (req, res) => {
  try {
    const auth = getRequestAuthInfo(req);
    const id = String(req.params.id || '');
    const store = loadTemplatesStore();
    const existing = store.templates.find((t) => t.id === id);
    if (!existing) {
      res.status(404).json({ error: 'القالب غير موجود.' });
      return;
    }
    if (!canMutateResource(auth, existing.createdBy)) {
      res.status(403).json({ error: 'ليست لديك صلاحية حذف هذا القالب.' });
      return;
    }
    saveTemplatesStore({
      categories: store.categories,
      templates: store.templates.filter((t) => t.id !== id),
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[book-templates DELETE error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر حذف القالب.' });
  }
});

app.post('/api/book-templates/:id/duplicate', requireAuthIfLocked, (req, res) => {
  try {
    const auth = getRequestAuthInfo(req);
    const id = String(req.params.id || '');
    const store = loadTemplatesStore();
    const source = store.templates.find((t) => t.id === id);
    if (!source) {
      res.status(404).json({ error: 'القالب المطلوب نسخه غير موجود.' });
      return;
    }
    const now = new Date().toISOString();
    const copy: DynamicBookTemplate = {
      ...source,
      id: createTemplateId(),
      name: `${source.name} (نسخة)`,
      isFavorite: false,
      isSample: source.isSample,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: undefined,
      createdBy: auth.userId ?? undefined,
    };
    saveTemplatesStore({
      categories: store.categories,
      templates: [copy, ...store.templates],
    });
    res.status(201).json({ template: copy });
  } catch (err) {
    console.error('[book-templates DUPLICATE error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر نسخ القالب.' });
  }
});

app.patch('/api/book-templates/:id/toggle', requireAuthIfLocked, (req, res) => {
  try {
    const auth = getRequestAuthInfo(req);
    const id = String(req.params.id || '');
    const store = loadTemplatesStore();
    const idx = store.templates.findIndex((t) => t.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'القالب غير موجود.' });
      return;
    }
    const existing = store.templates[idx];
    if (!canMutateResource(auth, existing.createdBy)) {
      res.status(403).json({ error: 'ليست لديك صلاحية تغيير حالة هذا القالب.' });
      return;
    }
    const updated: DynamicBookTemplate = {
      ...existing,
      isActive: !existing.isActive,
      updatedAt: new Date().toISOString(),
    };
    const next = store.templates.slice();
    next[idx] = updated;
    saveTemplatesStore({ categories: store.categories, templates: next });
    res.json({ template: updated });
  } catch (err) {
    console.error('[book-templates TOGGLE error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر تغيير حالة القالب.' });
  }
});

app.patch('/api/book-templates/:id/favorite', requireAuthIfLocked, (req, res) => {
  try {
    const id = String(req.params.id || '');
    const store = loadTemplatesStore();
    const idx = store.templates.findIndex((t) => t.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'القالب غير موجود.' });
      return;
    }
    const updated: DynamicBookTemplate = {
      ...store.templates[idx],
      isFavorite: !store.templates[idx].isFavorite,
      updatedAt: new Date().toISOString(),
    };
    const next = store.templates.slice();
    next[idx] = updated;
    saveTemplatesStore({ categories: store.categories, templates: next });
    res.json({ template: updated });
  } catch (err) {
    console.error('[book-templates FAVORITE error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر تحديث المفضلة.' });
  }
});

app.get('/api/generated-letters', requireAuthIfLocked, (_req, res) => {
  res.json({ letters: loadGeneratedLetters() });
});

app.post('/api/generated-letters', requireAuthIfLocked, (req, res) => {
  try {
    const auth = getRequestAuthInfo(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : '';
    const templateName = typeof body.templateName === 'string' ? body.templateName.trim().slice(0, 140) : '';
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
    const finalText = typeof body.finalText === 'string' ? body.finalText.trim() : '';
    const letterNumber = typeof body.letterNumber === 'string' ? body.letterNumber.trim().slice(0, 60) : undefined;
    const staffNames = Array.isArray(body.staffNames)
      ? body.staffNames.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 50)
      : [];
    const values =
      body.values && typeof body.values === 'object' && !Array.isArray(body.values)
        ? (body.values as GeneratedLetterRecord['values'])
        : {};

    if (!templateId || !finalText) {
      res.status(400).json({ error: 'بيانات الكتاب النهائي غير مكتملة.' });
      return;
    }

    const now = new Date().toISOString();
    const record: GeneratedLetterRecord = {
      id: createGeneratedLetterId(),
      templateId,
      templateName: templateName || 'قالب',
      category: category || 'عام',
      createdAt: now,
      letterNumber,
      staffNames,
      finalText: finalText.slice(0, 40000),
      values,
      createdBy: auth.userId ?? undefined,
    };

    const existing = loadGeneratedLetters();
    saveGeneratedLetters([record, ...existing]);

    // Update template's lastUsedAt timestamp
    const store = loadTemplatesStore();
    const tIdx = store.templates.findIndex((t) => t.id === templateId);
    if (tIdx !== -1) {
      const next = store.templates.slice();
      next[tIdx] = { ...next[tIdx], lastUsedAt: now };
      saveTemplatesStore({ categories: store.categories, templates: next });
    }

    res.status(201).json({ letter: record });
  } catch (err) {
    console.error('[generated-letters POST error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر حفظ الكتاب في السجل.' });
  }
});

app.delete('/api/generated-letters/:id', requireAuthIfLocked, (req, res) => {
  try {
    const auth = getRequestAuthInfo(req);
    const id = String(req.params.id || '');
    const letters = loadGeneratedLetters();
    const target = letters.find((l) => l.id === id);
    if (!target) {
      res.status(404).json({ error: 'السجل غير موجود.' });
      return;
    }
    if (!canMutateResource(auth, target.createdBy)) {
      res.status(403).json({ error: 'ليست لديك صلاحية حذف هذا السجل.' });
      return;
    }
    saveGeneratedLetters(letters.filter((l) => l.id !== id));
    res.json({ ok: true });
  } catch (err) {
    console.error('[generated-letters DELETE error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر حذف الكتاب من السجل.' });
  }
});

// ─────────────────────────────────────────────────────────────────
// Central Section Vehicles Registry («قاعدة بيانات عجلات القسم»)
// ─────────────────────────────────────────────────────────────────
app.get('/api/vehicles', requireAuthIfLocked, (_req, res) => {
  res.json({ vehicles: loadVehicles() });
});

app.post('/api/vehicles', requireAuthIfLocked, (req, res) => {
  try {
    const auth = getRequestAuthInfo(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const plateNumber =
      typeof body.plateNumber === 'string' ? body.plateNumber.trim().slice(0, 60) : '';
    const vehicleType =
      typeof body.vehicleType === 'string' ? body.vehicleType.trim().slice(0, 120) : '';
    const notes =
      typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '';

    if (!plateNumber || !vehicleType) {
      res.status(400).json({ error: 'رقم العجلة ونوع العجلة حقول مطلوبة.' });
      return;
    }

    const normPlate = normalizeVehiclePlate(plateNumber);
    if (!normPlate) {
      res.status(400).json({ error: 'أدخل رقم عجلة صالحاً.' });
      return;
    }

    const vehicles = loadVehicles();
    if (vehicles.some((v) => normalizeVehiclePlate(v.plateNumber) === normPlate)) {
      res.status(409).json({ error: 'رقم العجلة مسجل مسبقاً في قاعدة بيانات القسم.' });
      return;
    }

    const now = new Date().toISOString();
    const created: VehicleRecord = {
      id: createVehicleId(),
      plateNumber,
      vehicleType,
      ...(notes ? { notes } : {}),
      createdAt: now,
      updatedAt: now,
      createdBy: auth.userId ?? undefined,
    };

    saveVehicles([created, ...vehicles]);
    res.status(201).json({ vehicle: created });
  } catch (err) {
    console.error('[vehicles POST error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر حفظ بيانات العجلة.' });
  }
});

app.put('/api/vehicles/:id', requireAuthIfLocked, (req, res) => {
  try {
    const auth = getRequestAuthInfo(req);
    const id = String(req.params.id || '');
    const vehicles = loadVehicles();
    const idx = vehicles.findIndex((v) => v.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'العجلة غير موجودة في السجل.' });
      return;
    }
    const existing = vehicles[idx];
    if (!canMutateResource(auth, existing.createdBy)) {
      res.status(403).json({ error: 'ليست لديك صلاحية تعديل بيانات هذه العجلة.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const plateNumber =
      typeof body.plateNumber === 'string'
        ? body.plateNumber.trim().slice(0, 60)
        : existing.plateNumber;
    const vehicleType =
      typeof body.vehicleType === 'string'
        ? body.vehicleType.trim().slice(0, 120)
        : existing.vehicleType;
    const notes =
      typeof body.notes === 'string'
        ? body.notes.trim().slice(0, 300)
        : (existing.notes ?? '');

    if (!plateNumber || !vehicleType) {
      res.status(400).json({ error: 'رقم العجلة ونوع العجلة حقول مطلوبة.' });
      return;
    }

    const normPlate = normalizeVehiclePlate(plateNumber);
    if (!normPlate) {
      res.status(400).json({ error: 'أدخل رقم عجلة صالحاً.' });
      return;
    }

    if (
      vehicles.some(
        (v) => v.id !== id && normalizeVehiclePlate(v.plateNumber) === normPlate,
      )
    ) {
      res.status(409).json({ error: 'رقم العجلة مسجل مسبقاً لعجلة أخرى.' });
      return;
    }

    const updated: VehicleRecord = {
      ...existing,
      plateNumber,
      vehicleType,
      notes: notes || undefined,
      updatedAt: new Date().toISOString(),
    };

    const next = vehicles.slice();
    next[idx] = updated;
    saveVehicles(next);
    res.json({ vehicle: updated });
  } catch (err) {
    console.error('[vehicles PUT error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر تحديث بيانات العجلة.' });
  }
});

app.delete('/api/vehicles/:id', requireAuthIfLocked, (req, res) => {
  try {
    const auth = getRequestAuthInfo(req);
    const id = String(req.params.id || '');
    const vehicles = loadVehicles();
    const existing = vehicles.find((v) => v.id === id);
    if (!existing) {
      res.status(404).json({ error: 'العجلة غير موجودة في السجل.' });
      return;
    }
    if (!canMutateResource(auth, existing.createdBy)) {
      res.status(403).json({ error: 'ليست لديك صلاحية حذف هذه العجلة.' });
      return;
    }
    saveVehicles(vehicles.filter((v) => v.id !== id));
    res.json({ ok: true });
  } catch (err) {
    console.error('[vehicles DELETE error]', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'تعذّر حذف العجلة.' });
  }
});

app.post('/api/generate', requireAuthIfLocked, async (req, res) => {
  const requestId = 'G' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
  const startedAt = Date.now();
  const deadlineAt = startedAt + REQUEST_TIMEOUTS.totalRequestMs;
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });
  const isAborted = () => clientClosed;

  try {
    const body = (req.body ?? {}) as GenerateRequestBody;
    const contentFromClient = typeof body.content === 'string' ? body.content.trim() : '';
    const userRequest = extractUserRequest(body.userRequest, contentFromClient);
    const history = sanitizeHistory(body.history);
    const memory = sanitizeMemory(body.memory);
    const rawNames =
      typeof body.rawNames === 'string' && body.rawNames.trim().length > 0
        ? body.rawNames
        : DEFAULT_NAMES;

    if (!userRequest) {
      res.status(400).json({ error: 'محتوى الطلب فارغ.' });
      return;
    }

    if (userRequest.length > 25000) {
      res.status(400).json({ error: 'حجم الطلب يتجاوز الحد المسموح.' });
      return;
    }
    console.log(`[api/generate] start req=${requestId} chars=${userRequest.length}`);

    // 1. Live Asia/Baghdad clock & programmatic date/dispatch calculation
    const requestTime = new Date();
    const previousLetter = getPreviousAssistantLetter(body.previousLetter, history);
    const hasPreviousLetter = previousLetter.length > 20;

    // 2. Authoritative Server-Side Intent Classification
    const intent = classifyIntent(userRequest, hasPreviousLetter);

    // For follow-up edits, let any new duration/date in userRequest override the old duration in previousLetter
    const followupHasNewDuration =
      /(يوم واحد|يومين|ثلاثه ايام|ثلاث ايام|اربعه ايام|اربع ايام|خمسه ايام|خمس ايام|سته ايام|سبعه ايام|اسبوع|\d+\s*(?:يوم|ايام))/.test(
        userRequest.replace(/[أإآا]/g, 'ا').replace(/ة/g, 'ه'),
      );
    const cleanedPrevForDates =
      intent === 'followup' && previousLetter && followupHasNewDuration
        ? previousLetter
            .replace(/لمدة\s+يوم\s+واحد[^.\n،,]*/g, '')
            .replace(/لمدة\s+(?:يومين|ثلاثة أيام|ثلاث أيام|أربعة أيام|خمسة أيام|\d+\s*أيام)[^.\n،,]*/g, '')
            .replace(/والعودة في اليوم نفسه/g, '')
        : previousLetter;

    const dateReport = resolveBaghdadDates(
      intent === 'followup' && cleanedPrevForDates
        ? `${cleanedPrevForDates}\n${userRequest}`
        : userRequest,
      requestTime,
    );

    // 3. Authoritative Deterministic Staff Resolution from Approved Directory
    // On follow-ups and refinements, also scan previousLetter so no existing employee loses their full name/ID!
    const staffScanText =
      intent === 'followup' && previousLetter
        ? `${userRequest}\n${previousLetter}`
        : userRequest;
    const staffReport =
      intent === 'question'
        ? {
            matches: [],
            confirmedMatches: [],
            ambiguousMatches: [],
            duplicateMatches: [],
            promptBlock: '',
          }
        : resolveStaffMentions(staffScanText, rawNames);

    // 4. Authoritative Server-Side Template & Knowledge Base Retrieval
    // For follow-ups, use combined query (previous letter + edit) to pick the right category/template
    const retrievalQuery =
      intent === 'followup' && previousLetter
        ? `${previousLetter.slice(0, 400)} ${userRequest}`
        : userRequest;
    const retrieval = retrieveTemplatesForRequest(
      retrievalQuery,
      intent,
      EXAMPLES,
      PATTERNS,
      memory,
      6,
    );

    // 4b. First-class «المواقف» (Daily Position Reports) scope & date resolution
    const positionScope =
      intent === 'write'
        ? detectPositionReportScope(userRequest)
        : intent === 'followup' && previousLetter && retrieval.qtype === 'موقف يومي'
          ? detectPositionReportScope(`${userRequest}\n${previousLetter}`)
          : null;
    const positionDate = positionScope ? resolvePositionReportDate(dateReport) : null;
    const isPurePositionTemplate =
      Boolean(positionScope) &&
      intent === 'write' &&
      !dateReport.hasConflict &&
      !dateReport.hasInvalidDate &&
      !dateReport.hasAmbiguity &&
      !hasPositionDetailMentions(userRequest, staffReport);

    // For pure «المواقف» requests (no attendee/absentee names or extra details), return exact approved template(s) deterministically
    if (isPurePositionTemplate && positionScope) {
      const posProtected = [
        positionDate?.dateFormatted ?? '',
        positionDate?.weekdayName ?? '',
      ].filter(Boolean);
      const rawDeterministicBody = buildPositionReportText(positionScope, positionDate);
      const deterministicBody = proofreadGeneratedLetter(
        rawDeterministicBody,
        posProtected,
        true,
      ).text;
      const deterministicCheck = verifyAssistantOutput({
        intent,
        userRequest,
        body: deterministicBody,
        staffReport,
        dispatch: null,
        qtype: 'موقف يومي',
        positionScope,
        positionDate,
      });
      const rawDeterministicSummary = buildConciseSummary(
        intent,
        '',
        deterministicBody,
        staffReport,
        'موقف يومي',
        null,
        positionScope,
        positionDate,
      );
      const deterministicSummary = proofreadArabicOutput(rawDeterministicSummary, {
        mode: 'general',
        protectedValues: posProtected,
        addTerminalPunctuation: false,
      }).text;

      console.log(
        `[api/generate] done req=${requestId} model=deterministic-template intent=${intent} scope=${positionScope} elapsedMs=${Date.now() - startedAt}`,
      );

      res.json({
        reply: deterministicBody,
        summary: deterministicSummary,
        isGeneralQuestion: false,
        intent,
        modelUsed: 'deterministic-template',
        detectedCategory: 'المواقف',
        detectedType: 'موقف يومي',
        positionScope,
        usedIds: retrieval.picked.map((p) => p.item.id),
        usedExamples: retrieval.picked.map((p) => ({
          id: p.item.id,
          cat: p.item.cat,
          type: p.item.type,
          sim: Math.round(p.sim * 100),
          catMatch: p.catMatch,
          source: p.item.source || 'نموذج',
        })),
        memoryUsed: Boolean(retrieval.memoryPromptBlock),
        matchedStaff: [],
        verification: {
          passed: deterministicCheck.passed,
          retried: false,
          issues: deterministicCheck.issues,
          warnings: deterministicCheck.warnings,
        },
        dateInfo: {
          now: dateReport.now,
          summaryLine: dateReport.summaryLine,
          hasAmbiguity: dateReport.hasAmbiguity,
          hasConflict: dateReport.hasConflict,
          hasInvalidDate: dateReport.hasInvalidDate,
          expressions: dateReport.expressions,
          dispatch: null,
        },
      });
      return;
    }

    // 5. Build clean, non-contradictory prompt & system instructions per intent
    const intentRule = buildIntentInstructions(intent);
    const system =
      intent === 'fix' || intent === 'question'
        ? [intentRule, DATE_RULES].join('\n\n')
        : [RULES, STYLE_RULES, DATE_RULES, intentRule].join('\n\n');

    const positionPromptBlock = positionScope
      ? buildPositionReportPromptBlock(positionScope, positionDate)
      : '';

    const promptSections = [
      intent === 'fix' || intent === 'question' ? '' : dateReport.promptBlock,
      staffReport.promptBlock,
      positionPromptBlock,
      retrieval.memoryPromptBlock,
      retrieval.examplesPromptBlock,
      intent === 'followup' && previousLetter
        ? `متن الكتاب السابق المراد تعديله بالكامل:\n${previousLetter}`
        : '',
      history.length > 0 && intent !== 'fix'
        ? [
            'سياق المحادثة السابقة (للاستمرارية فقط؛ لا تعتمد تواريخ قديمة منها كبديل عن المرجع الزمني الحالي):',
            ...history.slice(-6).map((m) =>
              m.role === 'user'
                ? `[طلب سابق للمستخدم]\n${m.content}`
                : `[رد سابق للمساعد]\n${m.content}`,
            ),
          ].join('\n\n')
        : '',
      `طلب المستخدم الحالي:\n${userRequest}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const ai = getGenAIClient();
    const desiredThinking: ThinkingLevelOption =
      intent === 'fix' || intent === 'question' ? 'minimal' : 'medium';

    // First generation call with automatic model fallback chain and strict timeout
    const primaryResult = await generateWithFallbackChain(
      ai,
      promptSections,
      system,
      desiredThinking,
      { requestId, deadlineAt, isAborted },
    );

    const rawReply = primaryResult.text;
    const modelUsed = primaryResult.modelUsed;
    if (!rawReply) {
      res.status(502).json({ error: 'لم يصل نص من الخدمة. يرجى المحاولة مرة أخرى.' });
      return;
    }

    let parsed = parseModelResponse(rawReply, intent);

    // 6. Mandatory Post-Generation Verification Gate
    let verification = verifyAssistantOutput({
      intent,
      userRequest,
      body: parsed.body,
      staffReport,
      dispatch: intent === 'fix' || intent === 'question' ? null : dateReport.dispatch,
      qtype: retrieval.qtype,
      previousLetter: intent === 'followup' ? previousLetter : undefined,
      positionScope,
      positionDate,
    });

    let retried = false;

    // If verification fails and enough deadline time remains, execute ONE targeted repair retry
    if (!verification.passed && deadlineAt - Date.now() > 6000 && !isAborted()) {
      retried = true;
      const repairPrompt = [
        'فشلت المسودة الأولى في اجتياز التحقق الإلزامي بسبب الأخطاء التالية (يجب تصحيحها جميعاً الآن دون استثناء):',
        ...verification.issues.map((iss, i) => `${i + 1}- ${iss}`),
        '',
        'المسودة الأولى التي تحتاج إصلاحاً:',
        parsed.body,
        '',
        staffReport.promptBlock,
        positionPromptBlock,
        retrieval.examplesPromptBlock,
        dateReport.promptBlock,
        intent === 'followup' && previousLetter
          ? `الكتاب السابق الكامل:\n${previousLetter}`
          : '',
        `طلب المستخدم الأصلي:\n${userRequest}`,
        '',
        'أعد إنتاج الرد كاملاً ومصححاً وفق صيغة [المختصر]: و [المتن]: فقط.',
      ]
        .filter(Boolean)
        .join('\n\n');

      try {
        const retryResult = await generateWithFallbackChain(
          ai,
          repairPrompt,
          system,
          desiredThinking,
          { requestId, deadlineAt, isAborted },
        );

        const retryRaw = retryResult.text;
        if (retryRaw) {
          const retryParsed = parseModelResponse(retryRaw, intent);
          const retryCheck = verifyAssistantOutput({
            intent,
            userRequest,
            body: retryParsed.body,
            staffReport,
            dispatch: intent === 'fix' || intent === 'question' ? null : dateReport.dispatch,
            qtype: retrieval.qtype,
            previousLetter: intent === 'followup' ? previousLetter : undefined,
            positionScope,
            positionDate,
          });

          // Keep retry result if it passed or has fewer issues than draft 1
          if (retryCheck.passed || retryCheck.issues.length <= verification.issues.length) {
            parsed = retryParsed;
            verification = retryCheck;
          }
        }
      } catch (retryErr) {
        console.warn(
          `[api/generate] retry skipped req=${requestId}:`,
          retryErr instanceof Error ? retryErr.message : String(retryErr),
        );
      }
    }

    // Deterministic final safety guard: never allow "ابتداءً من" in any dispatch letter
    const isDispatchOutput =
      Boolean(dateReport.dispatch && !dateReport.dispatch.conflict && !dateReport.dispatch.missingDeparture) ||
      retrieval.qtype === 'إيفاد' ||
      retrieval.qtype === 'تمديد';
    if (isDispatchOutput && (intent === 'write' || intent === 'followup' || intent === 'refine')) {
      const sanitizedBody = sanitizeForbiddenDispatchPhrases(
        parsed.body,
        retrieval.qtype,
        isDispatchOutput,
      );
      if (sanitizedBody !== parsed.body) {
        parsed = { ...parsed, body: sanitizedBody };
        verification = verifyAssistantOutput({
          intent,
          userRequest,
          body: parsed.body,
          staffReport,
          dispatch: dateReport.dispatch,
          qtype: retrieval.qtype,
          previousLetter: intent === 'followup' ? previousLetter : undefined,
          positionScope,
          positionDate,
        });
      }
    }

    let finalSummary = buildConciseSummary(
      intent,
      parsed.summary,
      parsed.body,
      staffReport,
      retrieval.qtype,
      dateReport.dispatch,
      positionScope,
      positionDate,
    );

    // Unified automatic linguistic proofreading pass (preserves names, IDs, dates, amounts, plates, abbreviations)
    try {
      const protectedTokens = buildProtectedTokensForGenerate(
        userRequest,
        staffReport,
        dateReport,
      );
      const proofreadBody = proofreadArabicOutput(parsed.body, {
        mode: intent === 'question' ? 'general' : intent === 'fix' ? 'auto' : 'letter',
        protectedValues: protectedTokens,
        preserveTemplateStructure:
          intent === 'write' || intent === 'followup' || intent === 'refine',
        addTerminalPunctuation:
          intent !== 'question' && (intent !== 'fix' || userRequest.length >= 25),
      });
      if (proofreadBody.changed && proofreadBody.text.trim()) {
        parsed = { ...parsed, body: proofreadBody.text };
      }

      if (finalSummary.trim()) {
        finalSummary = proofreadArabicOutput(finalSummary, {
          mode: 'general',
          protectedValues: protectedTokens,
          addTerminalPunctuation: false,
        }).text;
      }
    } catch (proofErr) {
      console.warn(
        `[api/generate] proofread fallback req=${requestId}:`,
        proofErr instanceof Error ? proofErr.message : String(proofErr),
      );
    }

    console.log(
      `[api/generate] done req=${requestId} model=${modelUsed} intent=${intent} elapsedMs=${Date.now() - startedAt} retried=${retried}`,
    );

    if (res.headersSent || clientClosed) {
      return;
    }

    res.json({
      reply: parsed.body,
      summary: finalSummary,
      isGeneralQuestion: parsed.isGeneralQuestion,
      intent,
      modelUsed,
      detectedCategory: retrieval.effCat,
      detectedType: retrieval.qtype,
      usedIds: retrieval.picked.map((p) => p.item.id),
      usedExamples: retrieval.picked.map((p) => ({
        id: p.item.id,
        cat: p.item.cat,
        type: p.item.type,
        sim: Math.round(p.sim * 100),
        catMatch: p.catMatch,
        source: p.item.source || 'نموذج',
      })),
      memoryUsed: Boolean(retrieval.memoryPromptBlock),
      matchedStaff: staffReport.matches.map((m) => ({
        queryPhrase: m.queryPhrase,
        status: m.status,
        title: m.preferredTitle,
        fullName: m.matched?.name ?? null,
        employeeId: m.matched?.employeeId ?? null,
        formattedInline: m.formattedInline ?? null,
      })),
      verification: {
        passed: verification.passed,
        retried,
        issues: verification.issues,
        warnings: verification.warnings,
      },
      dateInfo: {
        now: dateReport.now,
        summaryLine: intent === 'fix' || intent === 'question' ? '' : dateReport.summaryLine,
        hasAmbiguity: dateReport.hasAmbiguity,
        hasConflict: dateReport.hasConflict,
        hasInvalidDate: dateReport.hasInvalidDate,
        expressions: dateReport.expressions,
        dispatch: dateReport.dispatch,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const code =
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      typeof (err as { code?: unknown }).code === 'string'
        ? (err as { code: string }).code
        : '';
    const status =
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 0;

    console.error(
      `[/api/generate error] req=${requestId} elapsedMs=${Date.now() - startedAt} status=${status} code=${code}:`,
      message,
    );

    if (res.headersSent || clientClosed || message === 'CLIENT_ABORTED') {
      return;
    }

    if (message === 'MISSING_API_KEY') {
      res.status(503).json({
        error: 'الخدمة غير مهيّأة بعد. يرجى التحقق من إعداد مفتاح Gemini في لوحة Secrets.',
      });
      return;
    }
    if (code === 'ETIMEDOUT' || message.startsWith('TIMEOUT:')) {
      res.status(504).json({
        error: 'استغرقت الاستجابة وقتاً أطول من المعتاد وانتهت مهلة الانتظار. يرجى إعادة المحاولة.',
      });
      return;
    }
    if (message.startsWith('EMPTY_RESPONSE:')) {
      res.status(502).json({
        error: 'أعادت الخدمة استجابة فارغة. يرجى إعادة المحاولة.',
      });
      return;
    }
    if (status === 429 || /rate limit|quota/i.test(message)) {
      res.status(429).json({
        error: 'تم تجاوز حد الطلبات مؤقتاً. انتظر قليلاً ثم أعد المحاولة.',
      });
      return;
    }
    if (status === 401 || status === 403 || /api key|permission|unauth/i.test(message)) {
      res.status(403).json({
        error: 'تعذّر التحقق من صلاحية الاتصال بالخدمة. يرجى مراجعة إعدادات المفتاح في Secrets.',
      });
      return;
    }

    res.status(500).json({
      error: 'تعذّر إعداد الكتاب حالياً. يرجى المحاولة مرة أخرى.',
    });
  }
});

async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
