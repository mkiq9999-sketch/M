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
import { runCentralVerificationGate } from '../../src/lib/verificationGate.ts';
import { getAuthUser, requireAuth, requirePermission } from '../auth.ts';
import { REQUEST_TIMEOUTS, type ThinkingLevelOption } from '../config.ts';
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

        const staffReport = isGeneral
          ? {
              matches: [],
              confirmedMatches: [],
              ambiguousMatches: [],
              duplicateMatches: [],
              promptBlock: '',
            }
          : resolveStaffMentions(staffScanText, rawNames);

        const retrievalQuery =
          intent === 'followup' && previousLetter
            ? `${previousLetter.slice(0, 400)} ${effectiveRequest}`
            : effectiveRequest;
        const retrieval = retrieveTemplatesForRequest(
          retrievalQuery,
          intent,
          EXAMPLES,
          PATTERNS,
          memory,
          6,
        );

        const accessibleVehicles =
          isGeneral || internalTask === 'fix'
            ? []
            : loadVehicles().filter((v) => canReadResource(authUser, v, 'vehicles'));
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
        });

        const ai = getGenAIClient();
        const desiredThinking: ThinkingLevelOption =
          internalTask === 'fix' || isGeneral ? 'minimal' : 'medium';

        const primaryResult = await generateWithFallbackChain(
          ai,
          promptSections,
          system,
          desiredThinking,
          { requestId, deadlineAt, isAborted, parentSignal: clientController.signal },
        );

        const rawReply = primaryResult.text;
        const modelUsed = primaryResult.modelUsed;
        if (!rawReply) {
          res.status(502).json({ error: 'لم يصل نص من الخدمة. يرجى المحاولة مرة أخرى.' });
          return;
        }

        let parsed = parseModelResponse(rawReply, intent, internalTask);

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

        console.log(
          `[api/generate] done req=${requestId} model=${modelUsed} intent=${intent} gate=${finalGate.status} repaired=${finalGate.repaired} reverified=${finalGate.reverified} elapsedMs=${Date.now() - startedAt} retried=${retried}`,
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
    },
  );

  return router;
}
