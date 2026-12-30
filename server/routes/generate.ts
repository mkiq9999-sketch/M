import crypto from 'crypto';
import { Router } from 'express';
import { EXAMPLES, PATTERNS } from '../../src/data/knowledgeBase.ts';
import { resolveBaghdadDates } from '../../src/lib/baghdadTime.ts';
import {
  analyzeUserRequest,
  buildConciseSummary,
  buildPositionReportText,
  detectPositionReportScope,
  hasPositionDetailMentions,
  resolvePositionReportDate,
  resolveStaffMentions,
  retrieveTemplatesForRequest,
  sanitizeForbiddenDispatchPhrases,
  verifyAssistantOutput,
} from '../../src/lib/assistantEngine.ts';
import {
  proofreadArabicOutput,
  proofreadGeneratedLetter,
} from '../../src/lib/arabicProofreader.ts';
import { tryLocalFastPath } from '../../src/lib/localFastPath.ts';
import { evaluateOutputQuality } from '../../src/lib/qualityEvaluator.ts';
import { runCentralVerificationGate } from '../../src/lib/verificationGate.ts';
import { getAuthUser, requireAuth, requirePermission } from '../auth.ts';
import { REQUEST_TIMEOUTS, type ThinkingLevelOption } from '../config.ts';
import {
  getActiveLearningContextForUser,
  getLearningCacheVersion,
  incrementLearnedRuleUsage,
} from '../learningStore.ts';
import { generateRateLimiter } from '../middleware.ts';
import { canReadResource } from '../permissions.ts';
import {
  buildGenerationSystemPrompt,
  buildGenerationUserPrompt,
  buildPositionReportPromptBlock,
  buildProtectedTokensForGenerate,
  buildRepairPrompt,
  buildVehiclePromptBlock,
  shouldInjectVehiclesForTask,
  type HistoryMessage,
} from '../prompts/index.ts';
import {
  generateWithFallbackChain,
  getGenAIClient,
  parseModelResponse,
} from '../services/generation.ts';
import {
  buildResponseCacheKey,
  getCachedResponse,
  setCachedResponse,
} from '../services/perfCache.ts';
import {
  getActiveUserMemoryForGeneration,
  resolveAuthoritativeStaffForUser,
} from '../userDataStore.ts';
import { loadVehicles } from '../vehiclesStore.ts';
import { rejectOwnerTampering } from './shared.ts';

interface GenerateRequestBody {
  content?: unknown;
  userRequest?: unknown;
  history?: unknown;
  previousLetter?: unknown;
  quickAction?: unknown;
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

export function createGenerateRouter(): Router {
  const router = Router();

  router.post(
    '/',
    requireAuth,
    requirePermission('generate:create'),
    generateRateLimiter,
    async (req, res) => {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;

      const requestId = 'G' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
      const startedAt = Date.now();
      const deadlineAt = startedAt + REQUEST_TIMEOUTS.totalRequestMs;
      const clientController = new AbortController();
      let clientClosed = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          clientClosed = true;
          clientController.abort(new Error('CLIENT_ABORTED'));
        }
      });
      const isAborted = () => clientClosed;

      try {
        const body = (req.body ?? {}) as GenerateRequestBody;
        const contentFromClient = typeof body.content === 'string' ? body.content.trim() : '';
        const userRequest = extractUserRequest(body.userRequest, contentFromClient);
        const history = sanitizeHistory(body.history);
        // Security invariant: NEVER trust client-supplied memory, rules, rawNames, or system instructions.
        const memory = getActiveUserMemoryForGeneration(authUser.userId);
        const rawNames = resolveAuthoritativeStaffForUser(authUser.userId);

        if (!userRequest) {
          res.status(400).json({ error: 'محتوى الطلب فارغ.' });
          return;
        }
        if (userRequest.length > 25000) {
          res.status(400).json({ error: 'حجم الطلب يتجاوز الحد المسموح.' });
          return;
        }
        console.log(`[api/generate] start req=${requestId} chars=${userRequest.length}`);

        const requestTime = new Date();
        const previousLetter = getPreviousAssistantLetter(body.previousLetter, history);

        const requestAnalysis = analyzeUserRequest(userRequest, history, previousLetter);
        const threadAnalysis = requestAnalysis.thread;
        const taskClassification = requestAnalysis.classification;
        const intent = requestAnalysis.mappedIntent;
        const internalTask = requestAnalysis.primaryIntent;

        const effectiveRequest =
          threadAnalysis.isContinuation && threadAnalysis.accumulatedRequest
            ? threadAnalysis.accumulatedRequest
            : userRequest;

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

        const dateScanText =
          intent === 'followup' && cleanedPrevForDates
            ? `${cleanedPrevForDates}\n${userRequest}`
            : effectiveRequest;
        const dateReport = resolveBaghdadDates(dateScanText, requestTime);

        const requestAnalysisSummary = {
          primaryIntent: requestAnalysis.primaryIntent,
          operationType: requestAnalysis.operationType,
          domain: requestAnalysis.domain,
          detectedType: requestAnalysis.detectedType,
          missingFields: requestAnalysis.missingFields,
          needsClarification: requestAnalysis.needsClarification,
          isFollowupOnPrevious: requestAnalysis.isFollowupOnPrevious,
          multiGoal: requestAnalysis.multiGoal,
        };

        // Short-circuit deterministically before invoking Gemini when the request is ambiguous/underspecified
        if (requestAnalysis.needsClarification && requestAnalysis.clarificationQuestion) {
          console.log(
            `[api/generate] clarification req=${requestId} task=${internalTask} domain=${requestAnalysis.domain} elapsedMs=${Date.now() - startedAt}`,
          );
          res.json({
            reply: requestAnalysis.clarificationQuestion,
            summary: '',
            isGeneralQuestion: true,
            intent: 'question',
            modelUsed: 'request-analyzer',
            detectedCategory: requestAnalysis.domain,
            detectedType: requestAnalysis.detectedType,
            usedIds: [],
            usedExamples: [],
            memoryUsed: false,
            matchedStaff: [],
            verification: {
              passed: true,
              retried: false,
              issues: [],
              warnings: [],
            },
            dateInfo: {
              now: dateReport.now,
              summaryLine: '',
              hasAmbiguity: dateReport.hasAmbiguity,
              hasConflict: dateReport.hasConflict,
              hasInvalidDate: dateReport.hasInvalidDate,
              expressions: dateReport.expressions,
              dispatch: null,
            },
            requestAnalysis: requestAnalysisSummary,
          });
          return;
        }

        const tAnalysisStart = Date.now();
        const staffScanText =
          intent === 'followup' && previousLetter
            ? `${effectiveRequest}\n${previousLetter}`
            : effectiveRequest;

        const isGeneral =
          internalTask === 'general_chat' ||
          internalTask === 'administrative_qa' ||
          internalTask === 'cliche_search' ||
          internalTask === 'clarification_needed' ||
          intent === 'question';
        const isPureFix = internalTask === 'fix' && intent === 'fix';
        const learningCtx = getActiveLearningContextForUser(authUser.userId);
        const analysisMs = Date.now() - tAnalysisStart;

        // Fast-path check for vehicle/staff lookups, simple clichés, clean text, and unambiguous deterministic fixes
        const needsVehiclesForLookup =
          isGeneral && /(?:عجل[ةه]|سيار[ةه]|لوح[ةه]|مرقم[ةه])/.test(userRequest);
        const shouldLoadVehiclesEarly =
          needsVehiclesForLookup ||
          (!isGeneral &&
            !isPureFix &&
            /(?:عجل[ةه]|سيار[ةه]|سائق|ايفاد|إيفاد|باص|كوستر|ستاركس|مركبه|مرقم[ةه])/.test(
              `${userRequest} ${previousLetter}`.replace(/[أإآا]/g, 'ا').replace(/ة/g, 'ه'),
            ));

        const tVehStart = Date.now();
        const accessibleVehicles = shouldLoadVehiclesEarly
          ? loadVehicles().filter((v) => canReadResource(authUser, v, 'vehicles'))
          : [];
        const vehicleMs = Date.now() - tVehStart;

        const tLocalStart = Date.now();
        const fastPath = tryLocalFastPath({
          userRequest,
          internalTask,
          mappedIntent: intent,
          rawNames,
          vehicles: accessibleVehicles,
          learnedReplacements: learningCtx.replacements,
        });
        const localMs = Date.now() - tLocalStart;

        if (fastPath) {
          if (fastPath.appliedLearnedRuleIds.length > 0) {
            incrementLearnedRuleUsage(fastPath.appliedLearnedRuleIds);
          }
          const totalMs = Date.now() - startedAt;
          console.log(
            `[api/generate] fast-path req=${requestId} route=${fastPath.route} score=${fastPath.qualityScore} totalMs=${totalMs}`,
          );
          res.json({
            reply: fastPath.reply,
            summary: fastPath.summary,
            isGeneralQuestion: fastPath.isGeneralQuestion,
            intent: fastPath.intent,
            modelUsed: fastPath.route,
            detectedCategory: requestAnalysis.domain,
            detectedType: requestAnalysis.detectedType,
            usedIds: [],
            usedExamples: [],
            memoryUsed: fastPath.appliedLearnedRuleIds.length > 0,
            matchedStaff: [],
            verification: {
              status: 'passed',
              passed: true,
              retried: false,
              repaired: false,
              reverified: false,
              autoRepairs: [],
              issues: [],
              warnings: fastPath.warnings,
            },
            dateInfo: {
              now: dateReport.now,
              summaryLine: '',
              hasAmbiguity: dateReport.hasAmbiguity,
              hasConflict: dateReport.hasConflict,
              hasInvalidDate: dateReport.hasInvalidDate,
              expressions: dateReport.expressions,
              dispatch: null,
            },
            requestAnalysis: requestAnalysisSummary,
            qualityScore: fastPath.qualityScore,
            metrics: {
              analysisMs,
              retrievalMs: 0,
              staffMs: 0,
              vehicleMs,
              localMs,
              llmMs: 0,
              verifyMs: 0,
              totalMs,
              route: fastPath.route,
            },
          });
          return;
        }

        const tStaffStart = Date.now();
        const staffReport =
          isGeneral || isPureFix
            ? {
                matches: [],
                confirmedMatches: [],
                ambiguousMatches: [],
                duplicateMatches: [],
                promptBlock: '',
              }
            : resolveStaffMentions(staffScanText, rawNames);
        const staffMs = Date.now() - tStaffStart;

        const tRetStart = Date.now();
        const retrievalQuery =
          intent === 'followup' && previousLetter
            ? `${previousLetter.slice(0, 400)} ${effectiveRequest}`
            : effectiveRequest;
        const retrieval = isPureFix
          ? {
              intent,
              qcat: null,
              effCat: null,
              qtype: 'تصحيح',
              picked: [],
              patternPhrases: [],
              patternCount: 0,
              examplesPromptBlock: '',
              memoryPromptBlock: '',
            }
          : retrieveTemplatesForRequest(
              retrievalQuery,
              intent,
              EXAMPLES,
              PATTERNS,
              memory,
              6,
            );
        const retrievalMs = Date.now() - tRetStart;

        const vehicleScanText =
          intent === 'followup' && previousLetter
            ? `${effectiveRequest}\n${previousLetter}`
            : effectiveRequest;
        const vehicleCtx = {
          intent,
          internalTask,
          qcat: retrieval.effCat ?? retrieval.qcat,
          qtype: retrieval.qtype,
          userRequest: effectiveRequest,
          previousLetter,
          vehicles: accessibleVehicles,
        };
        const vehiclePromptBlock = shouldInjectVehiclesForTask(vehicleCtx)
          ? buildVehiclePromptBlock(accessibleVehicles, vehicleScanText, vehicleCtx)
          : '';

        const positionScope =
          intent === 'write' || internalTask === 'context_continuation'
            ? detectPositionReportScope(effectiveRequest)
            : intent === 'followup' && previousLetter && retrieval.qtype === 'موقف يومي'
              ? detectPositionReportScope(`${effectiveRequest}\n${previousLetter}`)
              : null;
        const positionDate = positionScope ? resolvePositionReportDate(dateReport) : null;
        const isPurePositionTemplate =
          Boolean(positionScope) &&
          (intent === 'write' || internalTask === 'context_continuation') &&
          !dateReport.hasConflict &&
          !dateReport.hasInvalidDate &&
          !dateReport.hasAmbiguity &&
          !hasPositionDetailMentions(effectiveRequest, staffReport);

        if (isPurePositionTemplate && positionScope) {
          const posProtected = [
            positionDate?.dateFormatted ?? '',
            positionDate?.weekdayName ?? '',
          ].filter(Boolean);
          const rawDeterministicBody = buildPositionReportText(positionScope, positionDate);
          const gateCheck = runCentralVerificationGate({
            source: 'deterministic_position',
            intent,
            userRequest: effectiveRequest,
            text: rawDeterministicBody,
            staffReport,
            dispatch: null,
            qtype: 'موقف يومي',
            positionScope,
            positionDate,
            protectedTokens: posProtected,
          });
          const deterministicBody = gateCheck.finalText || proofreadGeneratedLetter(
            rawDeterministicBody,
            posProtected,
            true,
          ).text;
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
            `[api/generate] done req=${requestId} model=deterministic-template intent=${intent} task=${internalTask} scope=${positionScope} elapsedMs=${Date.now() - startedAt}`,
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
              status: gateCheck.status,
              passed: gateCheck.passed,
              retried: false,
              repaired: gateCheck.repaired,
              reverified: gateCheck.reverified,
              autoRepairs: gateCheck.autoRepairs,
              issues: gateCheck.issues,
              warnings: gateCheck.warnings,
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
            requestAnalysis: requestAnalysisSummary,
          });
          return;
        }

        const system = buildGenerationSystemPrompt({
          taskClassification,
          isGeneral,
          previousLetter,
          threadAnalysis,
          positionScope,
          requestAnalysis,
        });

        const positionPromptBlock = positionScope
          ? buildPositionReportPromptBlock(positionScope, positionDate)
          : '';

        const staffHash = crypto
          .createHash('sha1')
          .update(rawNames.slice(0, 1200) + ':' + rawNames.length)
          .digest('hex')
          .slice(0, 10);
        const cacheKey = buildResponseCacheKey({
          userId: authUser.userId,
          task: `${internalTask}:${intent}`,
          requestText: effectiveRequest,
          previousLetter,
          learningVersion: getLearningCacheVersion(),
          staffHash,
          vehicleCount: accessibleVehicles.length,
        });
        const cachedPayload = getCachedResponse<Record<string, unknown>>(cacheKey);
        if (cachedPayload) {
          const totalMs = Date.now() - startedAt;
          console.log(`[api/generate] cache-hit req=${requestId} totalMs=${totalMs}`);
          res.json({
            ...cachedPayload,
            metrics: {
              analysisMs,
              retrievalMs,
              staffMs,
              vehicleMs,
              localMs,
              llmMs: 0,
              verifyMs: 0,
              totalMs,
              route: 'response-cache',
            },
          });
          return;
        }

        const promptSections = buildGenerationUserPrompt({
          internalTask,
          intent,
          isGeneral,
          dateReport,
          staffReport,
          vehiclePromptBlock,
          positionPromptBlock,
          retrieval,
          previousLetter,
          history,
          threadAnalysis,
          userRequest,
          learnedStylePromptBlock: learningCtx.stylePromptBlock,
        });

        const ai = getGenAIClient();
        const needsMediumThinking =
          internalTask === 'incoming_analysis' ||
          (requestAnalysis.multiGoal && effectiveRequest.length > 320);
        const desiredThinking: ThinkingLevelOption =
          internalTask === 'fix' || isGeneral
            ? 'minimal'
            : needsMediumThinking
              ? 'medium'
              : 'low';

        const tLlmStart = Date.now();
        let rawReply = '';
        let modelUsed = '';
        let degraded = false;

        try {
          const primaryResult = await generateWithFallbackChain(
            ai,
            promptSections,
            system,
            desiredThinking,
            { requestId, deadlineAt, isAborted, parentSignal: clientController.signal },
          );
          rawReply = primaryResult.text;
          modelUsed = primaryResult.modelUsed;
        } catch (llmErr) {
          // Graceful safe local fallback ONLY for pure fix tasks so user text is never lost on 503/timeout
          if (isPureFix && !isAborted()) {
            const fallbackReport = proofreadArabicOutput(userRequest, {
              mode: 'free_text',
              learnedReplacements: learningCtx.replacements,
              addTerminalPunctuation: false,
            });
            rawReply = fallbackReport.text;
            modelUsed = 'local-fix-fallback';
            degraded = true;
            console.warn(
              `[api/generate] degraded local fix fallback req=${requestId}:`,
              llmErr instanceof Error ? llmErr.message : String(llmErr),
            );
          } else {
            throw llmErr;
          }
        }
        const llmMs = Date.now() - tLlmStart;

        if (!rawReply) {
          res.status(502).json({ error: 'لم يصل نص من الخدمة. يرجى المحاولة مرة أخرى.' });
          return;
        }

        let parsed = degraded
          ? { body: rawReply, summary: 'تم التدقيق محلياً مؤقتاً لتعذّر الاتصال بالخدمة.', isGeneralQuestion: false }
          : parseModelResponse(rawReply, intent, internalTask);

        // Apply active learned replacements cleanly after LLM output on fix/refine tasks
        let learnedIdsApplied: string[] = [];
        if (learningCtx.replacements.length > 0 && (intent === 'fix' || intent === 'refine')) {
          const lrReport = proofreadArabicOutput(parsed.body, {
            mode: intent === 'fix' ? 'free_text' : 'letter',
            learnedReplacements: learningCtx.replacements,
            addTerminalPunctuation: false,
          });
          if (!lrReport.revertedForSafety && lrReport.appliedLearnedRuleIds.length > 0) {
            parsed = { ...parsed, body: lrReport.text };
            learnedIdsApplied = lrReport.appliedLearnedRuleIds;
            incrementLearnedRuleUsage(learnedIdsApplied);
          }
        }

        let verification = verifyAssistantOutput({
          intent,
          userRequest: effectiveRequest,
          body: parsed.body,
          staffReport,
          dispatch: internalTask === 'fix' || isGeneral ? null : dateReport.dispatch,
          qtype: retrieval.qtype,
          previousLetter: intent === 'followup' ? previousLetter : undefined,
          positionScope,
          positionDate,
        });

        let retried = false;

        if (!verification.passed && deadlineAt - Date.now() > 6000 && !isAborted()) {
          retried = true;
          const repairPrompt = buildRepairPrompt({
            issues: verification.issues,
            draftBody: parsed.body,
            staffPromptBlock: staffReport.promptBlock,
            vehiclePromptBlock,
            positionPromptBlock,
            examplesPromptBlock: retrieval.examplesPromptBlock,
            datePromptBlock: dateReport.promptBlock,
            intent,
            previousLetter,
            userRequest,
          });

          try {
            const retryResult = await generateWithFallbackChain(
              ai,
              repairPrompt,
              system,
              desiredThinking,
              { requestId, deadlineAt, isAborted, parentSignal: clientController.signal },
            );

            const retryRaw = retryResult.text;
            if (retryRaw) {
              const retryParsed = parseModelResponse(retryRaw, intent, internalTask);
              const retryCheck = verifyAssistantOutput({
                intent,
                userRequest: effectiveRequest,
                body: retryParsed.body,
                staffReport,
                dispatch: internalTask === 'fix' || isGeneral ? null : dateReport.dispatch,
                qtype: retrieval.qtype,
                previousLetter: intent === 'followup' ? previousLetter : undefined,
                positionScope,
                positionDate,
              });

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

        const isDispatchOutput =
          Boolean(
            dateReport.dispatch &&
              !dateReport.dispatch.conflict &&
              !dateReport.dispatch.missingDeparture,
          ) ||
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
              userRequest: effectiveRequest,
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

        let finalSummary =
          internalTask === 'fix'
            ? 'تصحيح إملائي ونحوي وترقيمي للنص مع الحفاظ على المعنى الأصلي.'
            : isGeneral
              ? ''
              : buildConciseSummary(
                  intent,
                  parsed.summary,
                  parsed.body,
                  staffReport,
                  retrieval.qtype,
                  dateReport.dispatch,
                  positionScope,
                  positionDate,
                );

        let proofreadWarnings: string[] = [];
        const protectedTokens = buildProtectedTokensForGenerate(
          `${userRequest}\n${effectiveRequest}`,
          staffReport,
          dateReport,
        );
        try {
          if (finalSummary.trim()) {
            finalSummary = proofreadArabicOutput(finalSummary, {
              mode: 'general',
              protectedValues: protectedTokens,
              addTerminalPunctuation: false,
            }).text;
          }
        } catch (proofErr) {
          console.warn(
            `[api/generate] summary proofread fallback req=${requestId}:`,
            proofErr instanceof Error ? proofErr.message : String(proofErr),
          );
        }

        const tVerifyStart = Date.now();
        // Mandatory Central Verification Gate (safe auto-repair + re-verification on exact final output)
        const finalGate = runCentralVerificationGate({
          source: 'gemini',
          intent,
          userRequest: effectiveRequest,
          text: parsed.body,
          previousLetter: intent === 'followup' ? previousLetter : undefined,
          qtype: retrieval.qtype,
          staffReport,
          rawNames,
          dispatch: internalTask === 'fix' || isGeneral ? null : dateReport.dispatch,
          expectedFacts: {
            dates: dateReport.dispatch?.departure
              ? [
                  dateReport.dispatch.departure.dateFormatted,
                  ...(dateReport.dispatch.returnDate
                    ? [dateReport.dispatch.returnDate.dateFormatted]
                    : []),
                ]
              : undefined,
            weekdays: dateReport.dispatch?.departure
              ? [dateReport.dispatch.departure.weekdayName]
              : undefined,
            bookNumbers: requestAnalysis.extractedFacts.bookRefHints,
            governorates: requestAnalysis.extractedFacts.destination
              ? [requestAnalysis.extractedFacts.destination]
              : undefined,
            removedTarget: requestAnalysis.extractedFacts.removedTarget,
          },
          positionScope,
          positionDate,
          protectedTokens,
        });

        parsed = { ...parsed, body: finalGate.finalText };
        proofreadWarnings = Array.from(
          new Set([...proofreadWarnings, ...finalGate.warnings]),
        );

        const qualityEval = evaluateOutputQuality({
          intent,
          originalInput: effectiveRequest,
          outputText: parsed.body,
          isGeneralQuestion: parsed.isGeneralQuestion,
        });
        const verifyMs = Date.now() - tVerifyStart;
        const totalMs = Date.now() - startedAt;

        console.log(
          `[api/generate] done req=${requestId} model=${modelUsed} intent=${intent} gate=${finalGate.status} quality=${qualityEval.score} repaired=${finalGate.repaired} llmMs=${llmMs} totalMs=${totalMs} retried=${retried}`,
        );

        if (res.headersSent || clientClosed) {
          return;
        }

        const responsePayload = {
          reply: parsed.body,
          summary: finalSummary,
          isGeneralQuestion: parsed.isGeneralQuestion,
          intent,
          modelUsed,
          degraded,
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
          memoryUsed: Boolean(retrieval.memoryPromptBlock) || learnedIdsApplied.length > 0,
          matchedStaff: staffReport.matches.map((m) => ({
            queryPhrase: m.queryPhrase,
            status: m.status,
            title: m.preferredTitle,
            fullName: m.matched?.name ?? null,
            employeeId: m.matched?.employeeId ?? null,
            formattedInline: m.formattedInline ?? null,
          })),
          verification: {
            status: finalGate.status,
            passed: finalGate.passed,
            retried,
            repaired: finalGate.repaired,
            reverified: finalGate.reverified,
            autoRepairs: finalGate.autoRepairs,
            issues: finalGate.issues,
            warnings: proofreadWarnings,
            ...(finalGate.clarificationQuestion
              ? { clarificationQuestion: finalGate.clarificationQuestion }
              : {}),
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
          requestAnalysis: requestAnalysisSummary,
          qualityScore: qualityEval.score,
          metrics: {
            analysisMs,
            retrievalMs,
            staffMs,
            vehicleMs,
            localMs,
            llmMs,
            verifyMs,
            totalMs,
            route: degraded ? 'local-fix-fallback' : `llm:${desiredThinking}`,
          },
        };

        if (!degraded && finalGate.passed && qualityEval.passed) {
          setCachedResponse(cacheKey, responsePayload);
        }

        res.json(responsePayload);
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
    },
  );

  return router;
}
