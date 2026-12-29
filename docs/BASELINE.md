# BASELINE Inventory — سَديد (المساعد الإداري الذكي)

This document captures the baseline architecture, screens/components, `/api` routes, and letter-generation pipeline of the application **without modifying any source code, styles, or UI**.

> **Runtime, Build & Test Commands:**
> - Development: `npm run dev` (`tsx server.ts`)
> - Build frontend: `npm run build` (`vite build`)
> - Production start: `npm run start` (`cross-env NODE_ENV=production tsx server.ts`)
> - Regression tests: `npm test` (`tsx --test tests/*.test.ts`)
> - Staff directory validator: `npx tsx scripts/validate-staff.ts` (report saved at `docs/STAFF_DATA_REVIEW.md`)
>
> **Session Token & Client Storage:**
> - The Bearer **session token** is stored **strictly in memory** (`sessionToken` React state in `src/App.tsx`), **never** in `localStorage`. On page reload, the user re-authenticates via `LockScreen` if required.
> - Legacy `localStorage` keys (`dar_quran_*` and `sadeed_*_v1`) are migrated once at startup by `src/lib/storageMigration.ts` (copying only when the target `v2` key is absent and verifying before removing the old key). Deprecated token keys (`dar_quran_user_token`, `sadeed_user_token`, `sadeed_session_token`) are purged without migrating.
>
> **Environment Variables (see `.env.example`):**
> - Required: `GEMINI_API_KEY` (server-side AI calls).
> - Initial owner bootstrap (optional, minimum 12 chars): `OWNER_INITIAL_PASSWORD`, `OWNER_USERNAME` (default `owner`). Deleted from `process.env` immediately after startup bootstrap; `POST /api/auth/setup-owner` returns `404` once an owner exists or if `OWNER_INITIAL_PASSWORD` was not set at startup.
> - Proxy & server: `TRUST_PROXY` (numeric hop count, e.g. `0` or `1`, never `true`), `PORT` (default `3000`), `APP_URL`, `NODE_ENV`.
> - Optional confined store paths: `USERS_STORE_PATH`, `AUTH_SETTINGS_PATH`, `BOOK_TEMPLATES_STORE_PATH`, `GENERATED_LETTERS_STORE_PATH`, `VEHICLES_STORE_PATH`, `USER_SPACES_DIR`, `REFERENCE_STAFF_STORE_PATH`.

---

## 1. Screens / Views & Components

Navigation is driven by `ActiveView` in `src/types.ts`:
`'compose' | 'leaves' | 'outgoingAction' | 'bookTemplates' | 'staff' | 'memory' | 'templates' | 'knowledge' | 'log' | 'theme' | 'settings'`.

When `authStatus && !authStatus.authenticated`, `src/App.tsx` renders **`LockScreen`** instead of the app shell. Once authenticated, `src/App.tsx` wraps the layout in `ElectronicBookProvider` and renders `Sidebar`, `OfflineBanner`, `Header`, and the active view inside `<main>`.

### 1.1 Sidebar Navigation (`Sidebar.tsx`)
The sidebar currently exposes 4 primary navigation buttons plus the external electronic book link and analog clock:
- `compose` — **مساحة العمل** (`ThreeRectanglesWorkspace`)
- `log` — **السجل** (`UsageLogView`)
- `staff` — **إدارة البيانات** (`StaffDirectoryView`)
- `settings` — **الإعدادات** (`SettingsView`)
- External action: `ElectronicBookButton` (`variant="sidebar"`)
- Clock widget: `AnalogClock`

### 1.2 All Views & Main Components (`src/components/`, 26 files)

| Component / View | Role & Key Details | Rendered From / Child Components |
| --- | --- | --- |
| `LockScreen.tsx` | Mandatory fail-closed authentication gate (first-time owner setup or user login). | `App.tsx` when unauthenticated |
| `Sidebar.tsx` | Collapsible RTL 3D sidebar with app branding, live Baghdad `AnalogClock`, nav items (`compose`, `log`, `staff`, `settings`), staff/review/log badges, `ElectronicBookButton`, and logout trigger. | `App.tsx` |
| `Header.tsx` | Sticky top bar showing active view title (`VIEW_TITLES`), Baghdad live `HH:MM` clock (`ar-IQ`), `HeaderShareInstallButton`, theme toggle, and settings/profile shortcuts. | `App.tsx` |
| `ThreeRectanglesWorkspace.tsx` | Default `compose` workspace with three-rectangle workflow (input, output, summary), quick actions, deterministic builders for dispatch/resumption/departure/daily position reports, and embedded sub-tabs. Uses `'ق.ظ'` / `'ب.ظ'` selectors for resumption (`mobResumptionTime`, default `'ق.ظ'`) and departure (`infTime`, default `'ب.ظ'`). | `App.tsx` (`activeView === 'compose'`). Embeds `OutgoingActionView`, `EndorsementsView`, `LeavesView`, `StaffSearchInput`, `ClearDatePicker`, `ElectronicBookButton`. |
| `LeavesView.tsx` | Leave management & drafting workspace (`إجازات`). | `App.tsx` (`activeView === 'leaves'`) & embedded in `ThreeRectanglesWorkspace`. Uses `StaffSearchInput`, `ClearDatePicker`, `ElectronicBookButton`. |
| `OutgoingActionView.tsx` | Local «عمل صادر» document analysis/extraction workspace (zero AI, uploads to `POST /api/outgoing/analyze`). | `App.tsx` (`activeView === 'outgoingAction'`) & embedded in `ThreeRectanglesWorkspace`. Uses `ArabicCalendarModal`, `ElectronicBookButton`. |
| `EndorsementsView.tsx` | Official endorsements / confirmations drafting («التأييدات»). | Embedded in `ThreeRectanglesWorkspace`. Uses `StaffSearchInput`, `ElectronicBookButton`. |
| `BookTemplatesView.tsx` | Dynamic book templates library (CRUD, duplicate, activate/toggle, favorite, dynamic field rendering, save/delete generated letters). | `App.tsx` (`activeView === 'bookTemplates'`). Uses `StaffSearchInput`, `ClearDatePicker`, `ElectronicBookButton`. |
| `StaffDirectoryView.tsx` | Unified data management view with two internal sections controlled by `initialSection` (`'staff' \| 'vehicles'`): (1) Staff directory (table/edit modes, search, confirmed/review filter, reset default) and (2) **Vehicles manager** (CRUD, search, delete confirmation). Note: there is **no standalone `VehiclesView.tsx`** file in this snapshot. | `App.tsx` (`activeView === 'staff'`) |
| `MemoryView.tsx` | Smart memory manager (active/disabled rules, propose rule, pending suggestions approve/reject, conflict resolution, corrections list, import/clear memory). | `App.tsx` (`activeView === 'memory'`) |
| `TemplatesView.tsx` | Pre-built administrative prompt templates; selecting one populates `originalText` and switches to `compose`. | `App.tsx` (`activeView === 'templates'`) |
| `KnowledgeView.tsx` | Read-only viewer for the built-in knowledge base (`EXAMPLES`, `PATTERNS`). | `App.tsx` (`activeView === 'knowledge'`) |
| `UsageLogView.tsx` | Saved history log (reopen in compose, delete single record, clear all, restore backup, storage notice). | `App.tsx` (`activeView === 'log'`) |
| `SettingsView.tsx` | App settings, dark/light mode, processing mode (`auto`/`manual`), theme configuration, memory import, and auth/user/RBAC administration panel. | `App.tsx` (`activeView === 'settings' \| 'theme'`) |
| `ThemeCustomizerView.tsx` | Standalone theme customizer UI component (accent/bg/text colors, font family/size, card radius, line height). Imported in `App.tsx`; `activeView === 'theme'` currently renders `SettingsView`. | Component present in `src/components/ThemeCustomizerView.tsx` |
| `Composer.tsx` | Legacy/alternative chat-style prompt composer component (not mounted in current `App.tsx` `compose` route, which mounts `ThreeRectanglesWorkspace`). | Component present in `src/components/Composer.tsx` |
| `LetterOutputCard.tsx` | Reusable letter output display/copy card component. | Component present in `src/components/LetterOutputCard.tsx` |
| `AnalogClock.tsx` | Live Baghdad-time analog clock (accepts `clockOffsetMs`). | `Sidebar.tsx` |
| `ArabicCalendarModal.tsx` | Saturday-first Gregorian calendar modal with Arabic month/weekday names (`getDaysInMonthUtc`, `buildSaturdayFirstMonthGrid`). | `ClearDatePicker.tsx`, `OutgoingActionView.tsx` |
| `ClearDatePicker.tsx` | Date input wrapping `ArabicCalendarModal`. | `ThreeRectanglesWorkspace`, `LeavesView`, `BookTemplatesView` |
| `StaffSearchInput.tsx` | Autocomplete staff search input backed by the approved staff directory. | `ThreeRectanglesWorkspace`, `LeavesView`, `BookTemplatesView`, `EndorsementsView` |
| `ElectronicBookButton.tsx` | Button that copies active letter text and opens the external electronic book portal. | `Sidebar`, `ThreeRectanglesWorkspace`, `LeavesView`, `OutgoingActionView`, `BookTemplatesView`, `EndorsementsView` |
| `ElectronicBookContext.tsx` | React context/provider managing clipboard copy + external tab navigation and feedback constants. | `App.tsx` |
| `HeaderShareInstallButton.tsx` | PWA share/install button in header. | `Header.tsx` |
| `OfflineBanner.tsx` | Banner displayed when client goes offline. | `App.tsx` |
| `ErrorBoundary.tsx` | React error boundary wrapper. | App safety boundary |

---

## 2. Backend `/api` Routes (`server.ts`, 44 Routes)

All protected routes use Bearer session tokens validated by `requireAuth` and RBAC checks via `requirePermission(...)` / `requireOwner` / resource-level helpers (`canReadResource`, `canUpdateResource`, `canShareResource`, `canDeleteResource`). Most authenticated mutating routes also call `rejectOwnerTampering(...)`.

Public routes are strictly limited to: `GET /api/health`, `GET /api/time`, `GET /api/auth/status`, `POST /api/auth/login`, and `POST /api/auth/logout` (plus `POST /api/auth/setup-owner` only when no owner exists **and** `OWNER_INITIAL_PASSWORD` was configured at startup). Rate limiting (`express-rate-limit`) enforces `10` attempts / `15` min on `POST /api/auth/login` and `10` requests / `1` min on `POST /api/generate`.

> **Note:** The unused `POST /api/upload` route has been removed. `uploadJsonParser` (25 MB JSON parser) is **kept** because `POST /api/outgoing/analyze` still uses it.

| # | Method | Path | Auth / Permission | Request Body / Notes | Response Shape |
| --- | --- | --- | --- | --- | --- |
| 1 | `GET` | `/api/health` | Public | — | `{ ok, modelsConfigured, hasApiKey }` |
| 2 | `GET` | `/api/time` | Public (`Cache-Control: no-store`) | — | `{ now: BaghdadNow, serverEpochMs }` |
| 3 | `GET` | `/api/auth/status` | Public (checks Bearer if present) | — | `{ lockEnabled, hasOwner, ownerSetupAvailable, authenticated, user: { id, username, role, permissions } \| null, allowedSyncEmails, limits: { minUsernameLen, minOwnerPinLen, minOwnerInitialPasswordLen, minStandardPasswordLen } }` |
| 4 | `POST` | `/api/auth/setup-owner` | First-run only (`404` if owner exists or `OWNER_INITIAL_PASSWORD` unset) | `{ username, password, ownerEmail?, enableLock? }` (min 12 chars) | `201 { token, user, lockEnabled }` |
| 5 | `POST` | `/api/auth/login` | Public (rate-limited: 10 / 15m per IP) | `{ username, password }` | `{ token, user }` |
| 6 | `POST` | `/api/auth/logout` | Public (revokes Bearer token if present) | — | `{ ok: true }` |
| 7 | `GET` | `/api/auth/permissions` | `requireOwner` | — | `{ permissions }` |
| 8 | `GET` | `/api/auth/users` | `requireOwner` | — | `{ users }` |
| 9 | `POST` | `/api/auth/users` | `requireOwner` | `{ username, password, role?, permissions? }` | `201 { user }` |
| 10 | `PUT` | `/api/auth/users/:id/permissions` | `requireOwner` | `{ permissions?, disabled? }` | `{ user }` |
| 11 | `DELETE` | `/api/auth/users/:id` | `requireOwner` | — | `{ ok: true }` |
| 12 | `PUT` | `/api/auth/settings` | `requireOwner` | `{ lockEnabled?, allowedSyncEmails? }` | `{ settings }` |
| 13 | `GET` | `/api/staff-directory` | `requireAuth`, `staff:read` | Loads authoritative directory from `server/data/staff-directory.txt` | `{ rawNames, updatedAt }` |
| 14 | `GET` | `/api/book-templates` | `requireAuth`, `templates:read` | — | `{ categories, templates }` |
| 15 | `POST` | `/api/book-templates` | `requireAuth`, `templates:create` | `{ name, category, description?, bodyTemplate, fields?, isActive?, isFavorite?, isSample? }` | `201 { template, categories }` |
| 16 | `PUT` | `/api/book-templates/:id` | `requireAuth`, `templates:update` (+ `canUpdateResource`) | Editable template fields | `{ template, categories }` |
| 17 | `PATCH` | `/api/book-templates/:id/sharing` | `requireAuth`, `templates:share` (+ `canShareResource`) | `{ visibility, sharedWith }` | `{ template }` |
| 18 | `DELETE` | `/api/book-templates/:id` | `requireAuth`, `templates:delete` (+ `canDeleteResource`) | — | `{ ok: true }` |
| 19 | `POST` | `/api/book-templates/:id/duplicate` | `requireAuth`, `templates:create` (+ `canReadResource`) | — | `201 { template }` |
| 20 | `PATCH` | `/api/book-templates/:id/toggle` | `requireAuth`, `templates:update` (+ `canUpdateResource`) | — | `{ template }` |
| 21 | `PATCH` | `/api/book-templates/:id/favorite` | `requireAuth`, `templates:read` (+ `canReadResource`, per-user `favoritedBy`) | — | `{ template }` |
| 22 | `GET` | `/api/generated-letters` | `requireAuth`, `letters:read` | — | `{ letters }` |
| 23 | `POST` | `/api/generated-letters` | `requireAuth`, `letters:create` | `{ templateId, templateName?, category?, finalText, letterNumber?, staffNames?, values? }` | `201 { letter }` |
| 24 | `DELETE` | `/api/generated-letters/:id` | `requireAuth`, `letters:delete` (+ `canDeleteResource`) | — | `{ ok: true }` |
| 25 | `GET` | `/api/vehicles` | `requireAuth`, `vehicles:read` | — | `{ vehicles }` |
| 26 | `POST` | `/api/vehicles` | `requireAuth`, `vehicles:create` | `{ plateNumber, vehicleType, notes? }` (`409` on per-owner duplicate `normalizeVehiclePlate`) | `201 { vehicle }` |
| 27 | `PUT` | `/api/vehicles/:id` | `requireAuth`, `vehicles:update` (+ `canUpdateResource`) | `{ plateNumber?, vehicleType?, notes? }` | `{ vehicle }` |
| 28 | `PATCH` | `/api/vehicles/:id/sharing` | `requireAuth`, `vehicles:share` (+ `canShareResource`) | `{ visibility, sharedWith }` | `{ vehicle }` |
| 29 | `DELETE` | `/api/vehicles/:id` | `requireAuth`, `vehicles:delete` (+ `canDeleteResource`) | — | `{ ok: true }` |
| 30 | `GET` | `/api/memory` | `requireAuth`, `memory:read` | — | `{ memory }` |
| 31 | `PUT` | `/api/memory` | `requireAuth`, `memory:update` | `{ memory }` / store fields | `{ memory }` |
| 32 | `POST` | `/api/memory/rules` | `requireAuth`, `memory:create` | Rule payload | `201 { rule }` |
| 33 | `DELETE` | `/api/memory/rules/:id` | `requireAuth`, `memory:delete` | — | `{ ok: true }` |
| 34 | `POST` | `/api/memory/corrections` | `requireAuth`, `memory:create` | Correction payload | `201 { correction }` |
| 35 | `DELETE` | `/api/memory/corrections/:id` | `requireAuth`, `memory:delete` | — | `{ ok: true }` |
| 36 | `GET` | `/api/history` | `requireAuth`, `history:read` | — | `{ records }` |
| 37 | `POST` | `/api/history` | `requireAuth`, `history:create` | History record payload | `201 { record }` |
| 38 | `DELETE` | `/api/history/:id` | `requireAuth`, `history:delete` | — | `{ ok: true }` |
| 39 | `DELETE` | `/api/history` | `requireAuth`, `history:delete` | — | `{ ok: true }` |
| 40 | `POST` | `/api/outgoing/analyze` | `requireAuth` (`uploadJsonParser`, 25MB; max file 15MB, zero AI) | `{ fileName, dataBase64 }` | `{ ok: true, analysis }` |
| 41 | `GET` | `/api/staff` | `requireAuth`, `staff:read` | — | `{ referenceUpdatedAt, rawNames, privateNames, canEditReference }` |
| 42 | `PUT` | `/api/staff/private` | `requireAuth`, `staff:update` | `{ rawNames }` | `{ ok: true, updatedAt }` |
| 43 | `PUT` | `/api/staff/reference` | `requireAuth`, `staff:manage` | `{ rawNames }` (non-empty) | `{ ok: true, updatedAt }` |
| 44 | `POST` | `/api/generate` | `requireAuth`, `generate:create` | `{ content?, userRequest?, history?, previousLetter?, quickAction? }` (ignores client `memory`, `rawNames`, `system`) | `{ reply, summary, isGeneralQuestion, intent, modelUsed, detectedCategory, detectedType, positionScope?, usedIds, usedExamples, memoryUsed, matchedStaff, verification: { passed, retried, issues, warnings }, dateInfo: { now, summaryLine, hasAmbiguity, hasConflict, hasInvalidDate, expressions, dispatch } }` |

---

## 3. Letter-Generation Pipeline (`POST /api/generate`)

The pipeline runs strictly server-side using sanitized authoritative user memory and the server-only staff directory file (`server/data/staff-directory.txt`, no longer bundled in `src/data/knowledgeBase.ts`).

### Step 1 — Request & History Sanitization
- Extracts `userRequest` from `body.userRequest` or falls back to parsing `طلب المستخدم الحالي:` from `body.content`.
- Validates non-empty and `<= 25000` characters.
- Sanitizes up to the last 16 `history` messages (`content` capped at `12000` chars).
- Resolves `previousLetter` from `body.previousLetter` or the latest assistant message in `history` (if length `> 20`).

### Step 2 — Conversation Thread Analysis & 9-Task Intent Classification (`src/lib/assistantEngine.ts`)
- `analyzeConversationThread(...)` detects explicit topic switches, tracks accumulated slots (topic/type, destination province, duration, purpose, vehicle phrase), and builds `accumulatedRequest` for short multi-turn continuations.
- `classifyInternalTask(...)` classifies into 9 internal task types and maps them via `mapInternalTaskToIntent(...)` to 5 high-level intents (`TaskIntent`):
  1. `fix` → `'fix'` (explicit spell/grammar-only requests, or already-written text `>= 25` chars with formal markers, or final default fallback)
  2. `refine` → `'refine'` (style refinement / formalization)
  3. `cliche_search` → `'question'` (asking for an official cliché/rule)
  4. `incoming_analysis` → `'write'` (analyzing or replying to an incoming letter)
  5. `administrative_qa` → `'question'` (administrative rules/procedures Q&A)
  6. `followup` → `'followup'` (targeted edits on an existing `previousLetter`)
  7. `context_continuation` → `'write'` (multi-turn slot continuation)
  8. `general_chat` → `'question'` (greetings/general questions without strong letter keywords)
  9. `write` → `'write'` (formal letter creation commands or strong letter keywords)
- `classifyIntent(userRequest, hasPreviousLetter, history)` is the convenience wrapper returning `TaskIntent`.

### Step 3 — Live Baghdad Time & Date Resolution (`src/lib/baghdadTime.ts`)
- Uses `Asia/Baghdad` timezone via `Intl.DateTimeFormat` (`getBaghdadNow`).
- Resolves relative Iraqi/Arabic phrases (`اليوم`, `باجر`, `بعد باجر`, `أمس`, `بعد N أيام`, `الأسبوع القادم`, `نهاية الأسبوع`, weekdays), explicit dates (`DD/MM/YYYY`, `YYYY-MM-DD`, etc.), invalid dates (e.g., `31/02/2026`), and weekday-date conflicts.
- **Note on `ق.ظ` / `ب.ظ`**: `baghdadTime.ts` does **not** parse or emit `ق.ظ` / `ب.ظ`. Those abbreviations are handled as UI defaults (`ThreeRectanglesWorkspace.tsx`, `server/templatesStore.ts`), prompt clichés (`assistantEngine.ts`, `retrieval.ts`), and **protected tokens** (`arabicProofreader.ts`, `templateEngine.ts`, `server.ts`).
- **Dispatch calculation (`calculateInclusiveReturnDate`)**: departure counts as Day 1, so `returnDate = departureDate + (durationDays - 1)` (`inclusiveDaysBetween(dep, ret) === durationDays`).
  - 1 day: `لمدة يوم واحد، والعودة في اليوم نفسه`
  - 2+ days: `لمدة ${durationPhrase} والعودة بتاريخ (${ret.dateFormatted})` (no weekday name or `الموافق` after `بتاريخ`).
- For `followup` edits containing a new duration, old duration clauses are stripped from `previousLetter` before running `resolveBaghdadDates`.

### Step 4 — Deterministic Staff Matching (`resolveStaffMentions`)
- Skipped when `isGeneral` (`question` / `general_chat` / `administrative_qa` / `cliche_search`).
- Parses `rawNames` (`name | employeeId | status`), ignoring blank and `#` comment lines; flags any status other than `'مؤكد'` as `needsReview`.
- Scans longest n-gram windows (`6` down to `1` tokens) with Arabic normalization (`normalizeArabic`).
- Preserves role/honorific titles (`السائق`, `القارئ`, `المصور`, `الحاج`, `الشيخ`, `الدكتور`, `المهندس`, `المحاسب`, `الأستاذ`) without prepending `السيد`; forces `الشيخ الدكتور` for `خير الدين` (unless overridden by `السائق`/`المصور`/`القارئ`).
- Formats confirmed inline matches as: `${preferredTitle} (${displayName} / الرقم الوظيفي (${employeeId}))`.
- Entries whose status is anything other than `'مؤكد'` are **never** auto-selected; they are returned as `'ambiguous'` for manual confirmation, and their IDs are blocked by `verifyAssistantOutput`.
- On `followup`, scans both `effectiveRequest` and `previousLetter` so existing employees keep their full name and ID.

### Step 5 — Vehicles & Template Retrieval
- Loads accessible vehicles (`canReadResource`), matches plate/type via `normalizeVehiclePlate` (`server/vehiclesStore.ts`) and `normalizeArabic`, and falls back to the first 5 accessible vehicles in `vehiclePromptBlock`.
- `retrieveTemplatesForRequest(...)`:
  - Returns empty examples for `fix` and `question` intents (still includes relevant memory rules/corrections).
  - For `write` / `refine` / `followup`, scores `memory.corrections` (boost `+0.45`) + `EXAMPLES` using 3-gram TF-IDF cosine similarity plus category/type match bonuses, quality bonuses, and mismatch penalties, picking up to `k = 6` examples (max 5 of the exact detected type, max 2 of other types) and category `PATTERNS`.

### Step 6 — Deterministic «المواقف» (Daily Position Reports) Fast Path
- `detectPositionReportScope(...)` returns `'both' | 'managers' | 'staff' | null`.
- If pure position request (no conflict, no invalid date, no ambiguity, no attendance/staff details via `hasPositionDetailMentions`), returns exact approved text from `buildPositionReportText(scope, positionDate)` with `modelUsed: 'deterministic-template'`, run through proofreading + verification gate without calling Gemini.

### Step 7 — AI Generation & Response Parsing
- Builds system instructions (`intentRule + DATE_RULES` for `fix`/`isGeneral`; `RULES + STYLE_RULES + DATE_RULES + intentRule` otherwise).
- Thinking level: `'minimal'` for `fix`/`isGeneral`, `'medium'` otherwise.
- Calls `generateWithFallbackChain(...)` across `GENERATION_MODEL_CHAIN` with per-model and total deadline timeouts. Stops immediately on `401`/`403`.
- `parseModelResponse(...)` separates `[المختصر]:` / `[المتن]:` (or `[إجابة عامة]:` for questions). Calls `safeCleanLetterBody(...)` (strips markdown bold/headings, standalone top header lines, standalone bottom signature lines without truncating inside the body) for non-`fix` intents.

### Step 8 — Verification Gate & Single Repair Retry (`verifyAssistantOutput`)
Checks:
1. Non-empty output.
2. `question`: must not turn into a formal letter.
3. `fix`: must not invent administrative order wording, dispatch phrases, or bloat short input length (`> len * 2.5 + 80`).
4. `write` / `followup`: length `>= 40` and no truncated endings.
5. Confirmed staff: full name present, employee ID present, no `السيد` before role titles, `الشيخ الدكتور` / `الدكتور الشيخ` for `خير الدين`.
6. Duplicate-ID staff: must not insert `(${employeeId})`.
7. Dispatch (`إيفاد` / `تمديد`): forbids `ابتداءً من` / `ابتداءا من` / `ابتداء من`; checks departure date, same-day wording (`يوم واحد` + `العودة في اليوم نفسه`), or multi-day return date without leftover single-day wording.
8. Financial (`مكافأة` / `صرف`): forbids inventing concrete dinar amounts not supplied by user.
9. `followup`: must return full updated letter (`>= 45%` of `previousLetter.length`).
10. Vehicles: forbids inventing template vehicle types (`كرنفال`, `كوستر`, `هايس`, etc.) absent from user request / previous letter.
11. `المواقف`: enforces dual order (managers before staff) or single-scope exclusion, plus resolved weekday and date.

If verification fails and `> 6000ms` remains before deadline, performs **one** targeted repair retry passing the failed issues and draft, keeping the retry if it passes or has `<=` issues.

### Step 9 — Dispatch Wording Guard & Summary
- For dispatch/extension outputs (`write` / `followup` / `refine`), `sanitizeForbiddenDispatchPhrases(...)` deterministically rewrites `وذلك ابتداءً من يوم ...` → `وذلك في يوم ...`, `ابتداءً من ...` → `في ...` / `بتاريخ ...`, and normalizes `، والعودة بتاريخ يوم <weekday> الموافق (<date>)` → ` والعودة بتاريخ (<date>)`.
- If the body changed, `verifyAssistantOutput` is re-run.
- Builds concise summary via `buildConciseSummary(...)`.

### Step 10 — Central Proofreading Pass (`src/lib/arabicProofreader.ts`)
- Builds protected tokens via `buildProtectedTokensForGenerate(...)` starting with `['ق.ظ', 'ب.ظ']`, plus matched staff names/IDs/inline strings/query phrases, resolved date strings/weekdays, dispatch wording, and parenthesized numeric codes not tied to currency.
- Runs `proofreadArabicOutput(...)` on both body and summary:
  - Stage 0: `normalizeApprovedOfficialTitles` (canonicalizes margin-owner titles and fixes `المتزولي` → `المتولي`, skipping addressee/CC lines).
  - Stage 1A: Masks protected extra literals, built-in official entities, staff tuples, employee IDs, `ق.ظ`/`ب.ظ`, book numbers, durations, ellipsis placeholders, dates, URLs, emails.
  - Stage 2: Financial amount normalization/verification (`processFinancialAmountsInText`) with mismatch warnings.
  - Stage 1B: Masks remaining currency expressions and standalone numbers.
  - Stage 3: Contextual grammar pass → single-word lexicon pass → second contextual grammar pass.
  - Stage 4: Punctuation & spacing polish (+ optional terminal punctuation).
  - Stage 5: Safety guard — reverts to original input if empty, `> 35%` compact length drop, any Phase-A protected literal missing, or exception thrown.
