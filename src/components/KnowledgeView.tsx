import { BookOpen, ShieldCheck, Library } from 'lucide-react';
import { RULES, STYLE_RULES } from '../lib/retrieval';
import { DATE_RULES } from '../lib/baghdadTime';

export function KnowledgeView() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-bold text-ink">
          قاعدة المعرفة والمراجع الإدارية المعتمدة
        </h1>
        <p className="mt-1 text-[13.5px] text-ink-muted">
          القواعد الإدارية وأصول الكتب الرسمية ومراجع الصياغة في قسم دار القرآن الكريم.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Core Administrative Rules */}
        <section className="card-surface p-5">
          <div className="mb-4 flex items-center gap-3">
            <span className="icon-badge flex h-12 w-12 items-center justify-center rounded-2xl">
              <ShieldCheck className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-[16px] font-bold text-ink">
                القواعد الإدارية الإلزامية
              </h2>
              <span className="text-[12px] text-ink-muted">
                تُطبق على كافة الكتب والمخاطبات
              </span>
            </div>
          </div>
          <div className="max-h-[380px] overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-canvas p-4 font-mono text-[12.5px] leading-relaxed text-ink">
            {RULES}
          </div>
        </section>

        {/* Baghdad Time & Date Rules */}
        <section className="card-surface p-5">
          <div className="mb-4 flex items-center gap-3">
            <span className="icon-badge-ac2 flex h-12 w-12 items-center justify-center rounded-2xl">
              <BookOpen className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-[16px] font-bold text-ink">
                نظام الوقت والتاريخ وأيام الإيفاد
              </h2>
              <span className="text-[12px] text-ink-muted">
                توقيت بغداد الحصري واحتساب العودة
              </span>
            </div>
          </div>
          <div className="max-h-[380px] overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-canvas p-4 font-mono text-[12.5px] leading-relaxed text-ink">
            {DATE_RULES}
          </div>
        </section>
      </div>

      {/* Style & Learning Rules */}
      <section className="card-surface p-5">
        <div className="mb-4 flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent3-soft text-accent3">
            <Library className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-[16px] font-bold text-ink">
              تعليمات تعلّم الأسلوب والتحقق
            </h2>
            <span className="text-[12px] text-ink-muted">
              الاسترشاد بالنماذج السابقة والعبارات المتكررة
            </span>
          </div>
        </div>
        <div className="whitespace-pre-wrap rounded-xl border border-line bg-canvas p-4 font-mono text-[12.5px] leading-relaxed text-ink">
          {STYLE_RULES}
        </div>
      </section>
    </div>
  );
}
