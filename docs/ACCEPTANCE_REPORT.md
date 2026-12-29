# تقرير القبول النهائي — تطبيق سَديد (`Sadeed`)

تاريخ التقرير: `2026-12-29`

> **الخلاصة التنفيذية:** جميع المهام البرمجية والأمنية والاختبارات الآلية (**66/66**) وفحص الأنواع (`npm run lint` و`npx tsc --noEmit --noUnusedLocals`) والبناء الإنتاجي (`NODE_ENV=production npm run build`) **ناجحة**.
>
> **ملاحظة حاسمة قبل الاعتماد الكامل لإصدار الكتب الرسمية:** لا توجد أخطاء برمجية حاجبة للإطلاق، لكن يوجد **بندان يتطلبان قراراً بشرياً** وملاحظة تشغيلية واحدة:
> 1. وجود **56 منتسباً بدون رقم وظيفي** في `server/data/staff-directory.txt` (مما يجعل `scripts/validate-staff.ts` يخرج بالرمز `1` عمداً، بينما يرفض المحرك اختيارهم تلقائياً ويعيدهم كحالات ملتبسة `ambiguous`).
> 2. مساحة العمل لا تحتوي على مستودع `.git`، لذلك تعذّر إنشاء التزام (`git commit`) مستقل لكل مهمة.

---

## 1. ملخص النجاح/الفشل لكل مهمة مع الأوامر والنتائج

| المهمة | الحالة | الأوامر والنتائج |
|---|---|---|
| **1. نظافة البناء من نسخة جديدة وإزالة الكود غير المستخدم** | ✅ ناجحة | تحديث `.gitignore` إلى `/data/`، رفع `esbuild` إلى `^0.28.0`، حذف `bun.lock` و`Storage`، استبدال `__dirname` في `vite.config.ts` بـ `fileURLToPath`. نتيجة `npm ci --dry-run`: ناجحة بدون `--legacy-peer-deps`. نتيجة `npx tsc --noEmit --noUnusedLocals`: **EXIT 0**. |
| **2. استعادة لفظ الجلالة المبتور (`اللـ` / `الـ...`)** | ✅ ناجحة | تصحيح السجلين الوحيدين في `server/data/staff-directory.txt` (`824` و`10863`) و5 عبارات دينية في `src/data/knowledgeBase.ts`. نتيجة `scripts/validate-staff.ts`: **0 أسماء مبتورة**، **0 أرقام مكررة**، **0 أسطر تالفة** (راجع `docs/NAME_FIXES.md` و`docs/STAFF_DATA_REVIEW.md`). |
| **3. إزالة البيانات الشخصية من حزمة المتصفح** | ✅ ناجحة | فصل `TemplatesView.tsx` عن `knowledgeBase.ts` عبر `GET /api/knowledge/examples` المحمي. تنقيح 829 مثالاً في `knowledgeBase.ts` (**153** استبدالاً؛ راجع `docs/KNOWLEDGE_SANITIZATION.md`). انخفض حجم الحزمة من `1,678.55 kB` إلى `678.31 kB`. فحص `dist/assets/index-CxQysg5L.js`: **`bundleLeakedIds: []`** و**`bundleLeakedStaffCount: 0`** (من أصل 621 اسماً) و**`NO_DEFAULT_NAMES_IN_SRC`**. |
| **4. سلامة مطابقة المنتسبين** | ✅ ناجحة | أي سجل حالته ليست `مؤكد` أو بدون رقم وظيفي أو يحتوي على رقم مكرر (حتى لو كُتب `مؤكد`) أو يحتوي على `اللـ`/`الـ...` يُعاد كـ `ambiguous` ولا يُختار أو يُكمَل تلقائياً. تم التحقق بـ **6 اختبارات** في `tests/securityAndSafety.test.ts` (جميعها ناجحة). |
| **5. التصليب الأمني والتدقيق** | ✅ ناجحة | توثيق **45 مساراً** في `docs/SECURITY_AUDIT.md`. إضافة `requirePermission('generate:create')` ومحدد معدل الطلبات (10/دقيقة/مستخدم) وحارس التزامن (`429`) وفحص `convert`/`gs` (`503` عند الفقدان) ونقل محلل `25MB` بعد المصادقة في `POST /api/outgoing/analyze`. إصلاح خطأ `tesseract.js` الذي كان قد يُسقط الخادم عند رفع صورة تالفة بإضافة `errorHandler`. إضافة قفل عالمي لكل اسم مستخدم (10 محاولات/15د) بجانب قفل IP. فحص CSP: `cspOk: true`. |
| **6. اختبارات الانحدار للكتب الرسمية** | ✅ ناجحة | نتيجة `npm test`: **17 مجموعة / 66 اختباراً / 66 ناجحاً / 0 فاشل** (`duration_ms ~4.17s`) تغطي مطابقة الأسماء والرقم الوظيفي، التواريخ والإيفاد و`hasInvalidDate`، رفض غياب اسم الموظف في المخرجات، `sanitizeMemoryForPrompt`، `detectFileKind`، تنظيف المجلد المؤقت عند الخطأ، قفل الدخول بـ IP واسم المستخدم، بقاء الكتب بعد إلغاء الجلسات، تكرار ترحيل JSON→SQLite، وتقليص النسخ الاحتياطية إلى **14** نسخة. |
| **7. المعاملات وديمومة التخزين** | ✅ ناجحة | مراجعة جميع عمليات الكتابة متعددة الجداول في SQLite وضمّ `claimLegacyTemplatesAndLetters` داخل `withTransaction` واحدة. إنشاء `docs/BACKUP_RESTORE.md` (استعادة يدوية فقط) و`docs/DEPLOYMENT.md` (`SQLITE_DB_PATH` على قرص دائم وتثبيت `convert`/`gs` على Windows وLinux). |
| **8. دقة الوثائق وأسماء نماذج Gemini** | ✅ ناجحة | التحقق من أن كل الوثائق (`docs/BASELINE.md`, `docs/SECURITY_AUDIT.md`, `docs/DEPLOYMENT.md`) تؤكد حفظ رمز الجلسة **في الذاكرة فقط** وليس في `localStorage`. التحقق بـ `grep` أن أسماء نماذج Gemini موجودة **حصرياً** في `server/config.ts` (لم يُغيَّر أي اسم). |

### نتائج الفحص المباشر للمسارات والحزمة (`2026-12-29`)

```json
{
  "health": 200,
  "time": 200,
  "authStatus": 200,
  "cspOk": true,
  "protectedCount": 39,
  "non401": [],
  "setup1": 201,
  "setup2": 404,
  "kbWithAuth": 200,
  "kbExamplesReturned": 100,
  "outgoingWithAuthEmpty": 400,
  "bundleLeakedIds": [],
  "bundleLeakedStaffCount": 0
}
```

- أدوات الخادم الحالية:
  - `ImageMagick (convert)`: `6.9.11-60` (مثبّتة)
  - `Ghostscript (gs)`: `9.55.0` (مثبّتة)
- أسماء نماذج Gemini المعتمدة في `server/config.ts` فقط (دون أي تعديل):
  - `primary`: `gemini-helium`
  - `fallback`: `gemini-4-hydrogen`
  - `fast`: `gemini-3.5-flash-lite`
  - `transcribe`: `gemini-3.5-transcribe`
  - `embedding`: `gemini-embedding-2`

---

## 2. الملفات المُعدَّلة أو المُنشأة (مجمّعة حسب المهمة)

- **المهمة 1 (نظافة البناء والكود غير المستخدم):** `.gitignore`، `package.json`، `package-lock.json`، `vite.config.ts`، `server/auth.ts`، `server/templatesStore.ts`، `src/App.tsx`، `src/components/BookTemplatesView.tsx`، `src/components/SettingsView.tsx`، `src/lib/assistantEngine.ts`، `src/lib/outgoingActionParser.ts`، وحذف `bun.lock` و`Storage`.
- **المهمة 2 (استعادة لفظ الجلالة المبتور):** `server/data/staff-directory.txt` (مع مزامنة جدول `reference_staff` في SQLite)، `src/data/knowledgeBase.ts`، `docs/NAME_FIXES.md`، `docs/STAFF_DATA_REVIEW.md`.
- **المهمة 3 (إزالة البيانات الشخصية من المتصفح):** `src/data/knowledgeBase.ts`، `server/routes/knowledge.ts`، `server.ts`، `src/components/TemplatesView.tsx`، `src/App.tsx`، `docs/KNOWLEDGE_SANITIZATION.md`.
- **المهمة 4 (سلامة مطابقة المنتسبين):** `src/lib/assistantEngine.ts`، `src/lib/retrieval.ts`.
- **المهمة 5 (التصليب الأمني):** `server/auth.ts`، `server/middleware.ts`، `server/outgoingExtractor.ts`، `server/routes/userData.ts`، `server.ts`، `docs/SECURITY_AUDIT.md`.
- **المهمة 6 (اختبارات الانحدار والأمان):** `tests/securityAndSafety.test.ts` (وإصلاح `errorHandler` في `server/outgoingExtractor.ts` بعد أن كشفه الاختبار).
- **المهمة 7 (المعاملات والنسخ الاحتياطي والنشر):** `server/templatesStore.ts` (`claimLegacyTemplatesAndLetters` داخل معاملة واحدة)، `docs/BACKUP_RESTORE.md`، `docs/DEPLOYMENT.md`.
- **المهمة 8 والتقرير النهائي:** `docs/ACCEPTANCE_REPORT.md`.

---

## 3. الأرقام الوظيفية المكررة (`608`, `22126`, `29457`) والسجلات التي تتطلب قراراً بشرياً

التزاماً بالقاعدة الصارمة، **لم يتم تعديل** أي من الأرقام (`608`، `22126`، `29457`). وبسبب الاستيراد السابق المعتمد من المستخدم لقائمة الموظفين الجديدة، حالتها الفعلية الحالية في `server/data/staff-directory.txt` هي:

| الرقم | الحالة الحالية في `server/data/staff-directory.txt` | الإجراء البشري المطلوب |
|---|---|---|
| `608` | السطر `377`: `عبدالحسن علي ابراهيم محمد علي الفراتي \| 608 \| مؤكد` (لا يوجد تكرار حالياً) | تأكيد المطابقة مع السجل الرسمي للعتبة. |
| `29457` | السطر `399`: `علي ترم حسين شمخي \| 29457 \| مؤكد` (والسطر `35`: `احسان فيصل قرة حسين قرة \| 29458 \| مؤكد`) | تأكيد أن الفصل بين `29457` و`29458` مطابق للسجل الرسمي. |
| `22126` | غير مسند لأي سجل حالياً؛ السطر `608`: `هاشم عباس محمد عباس \|  \| بدون رقم وظيفي` (ومُعلَّق عليه في الترويسة بفك تعارض الرقم `22126`) | تزويد النظام بالرقم الوظيفي الرسمي الصحيح للمنتسب أو إبقاء الحالة `بدون رقم وظيفي`. |

بالإضافة إلى ذلك، يحتوي `docs/STAFF_DATA_REVIEW.md` على قائمة كاملة بـ **56 منتسباً بحالة `بدون رقم وظيفي`**. يمتنع النظام برمجياً عن اختيار أيٍ منهم تلقائياً ويُرجعهم بحالة `ambiguous` إلى حين استكمال أرقامهم الوظيفية رسمياً.

---

## 4. المشاكل والتحذيرات المتبقية مرتبة حسب الخطورة

1. **متوسطة (بيانات):** وجود **56 منتسباً** بحالة `بدون رقم وظيفي` في `server/data/staff-directory.txt` (تتطلب مراجعة الموارد البشرية؛ `validate-staff.ts` يخرج بالرمز `1`).
2. **متوسطة (حوكمة الإصدارات):** مساحة العمل لا تحتوي على مستودع `.git`، لذا لم تُنشأ التزامات (`git commits`) منفصلة لكل مهمة. يُنصح بتهيئة `git` قبل النشر المستقبلي.
3. **منخفضة (تحذير تبعية):** `express-rate-limit` يُظهر تحذير `WRN_ERL_DEPRECATED_DEFAULT_EXPORT` (يجب التبديل لاحقاً إلى الاستيراد المُسمّى `import { rateLimit } from 'express-rate-limit'`).
4. **منخفضة (تحذير بيئة تشغيل):** `node:sqlite` ما يزال يُظهر تحذير `ExperimentalWarning` في Node.js 22.
5. **منخفضة (حجم الحزمة):** تحذير Vite من تجاوز `dist/assets/index-CxQysg5L.js` حد `500 kB` (`678.31 kB` قبل الضغط / `171.69 kB` بعد gzip).

---

## 5. خطوات التشغيل المحلي والنشر الدقيق

```bash
# 1. تثبيت نظيف مطابق لملف القفل
npm ci

# 2. التحقق من الأنواع والكود غير المستخدم
npm run lint
npx tsc --noEmit --noUnusedLocals

# 3. تشغيل كامل الاختبارات الآلية
npm test

# 4. تدقيق دليل المنتسبين (يتطلب مراجعة الـ 56 سجلاً بدون رقم وظيفي)
npx tsx scripts/validate-staff.ts

# 5. بناء النسخة الإنتاجية وتشغيلها
NODE_ENV=production npm run build
NODE_ENV=production npm start
```

قبل التشغيل الإنتاجي، يُرجى التأكد من ضبط متغيرات البيئة التالية على الخادم (راجع `docs/DEPLOYMENT.md` و`docs/BACKUP_RESTORE.md`):
- `GEMINI_API_KEY` (مفتاح Gemini على الخادم فقط)
- `SQLITE_DB_PATH` داخل مجلد تخزين دائم (`data/app.sqlite`)
- `OWNER_INITIAL_PASSWORD` (للتشغيل الأول فقط عند عدم وجود مالك، بحد أدنى 12 حرفاً)
- `TRUST_PROXY` (عدد الوسطاء العكسيين، مثلاً `1` خلف Cloud Run)
- تثبيت `ImageMagick (convert)` و`Ghostscript (gs)` لدعم تحليل الكتب الصادرة محلياً.
