import { useEffect, useState } from 'react';
import { Search, Copy, Check, Filter } from 'lucide-react';
import type { ExampleItem } from '../types';
import { copyToClipboard } from '../lib/letterParser';

interface TemplatesViewProps {
  onUseTemplate: (promptText: string) => void;
  authHeaders?: (includeJson?: boolean) => Record<string, string>;
}

export function TemplatesView({ onUseTemplate, authHeaders }: TemplatesViewProps) {
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState<string>('الكل');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [patternCategories, setPatternCategories] = useState<string[]>([]);
  const [templates, setTemplates] = useState<ExampleItem[]>([]);

  useEffect(() => {
    let active = true;
    const headers = authHeaders ? authHeaders(false) : {};
    fetch('/api/knowledge/examples', { cache: 'no-store', headers })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: { categories?: string[]; examples?: ExampleItem[] } | null,
        ) => {
          if (!active || !data) return;
          if (Array.isArray(data.categories)) setPatternCategories(data.categories);
          if (Array.isArray(data.examples)) setTemplates(data.examples);
        },
      )
      .catch(() => {
        // Keep empty list safely on network failure
      });
    return () => {
      active = false;
    };
  }, [authHeaders]);

  const categories = ['الكل', ...patternCategories];

  const filtered = templates.filter((t) => {
    if (selectedCat !== 'الكل' && t.cat !== selectedCat) return false;
    if (!search.trim()) return true;
    const q = search.trim();
    return (
      t.id.includes(q) ||
      t.type.includes(q) ||
      t.cat.includes(q) ||
      t.req.includes(q) ||
      t.out.includes(q)
    );
  });

  async function handleCopy(id: string, text: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold text-ink">
            القوالب الإدارية والمراجع الرسمية
          </h1>
          <p className="mt-1 text-[13.5px] text-ink-muted">
            استعرض النماذج والقوالب المعتمدة في قسم دار القرآن الكريم واستخدمها مباشرة في مساحة العمل.
          </p>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <section className="card-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[240px] flex-1 max-w-md">
            <Search className="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث في القوالب والمواضيع..."
              className="h-11 w-full rounded-xl border border-line bg-canvas pr-11 pl-3.5 text-[15px] text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <Filter className="h-5 w-5 text-ink-muted" />
            <select
              value={selectedCat}
              onChange={(e) => setSelectedCat(e.target.value)}
              aria-label="تصفية حسب التصنيف"
              className="h-10 rounded-xl border border-line bg-canvas px-3.5 text-[13.5px] text-ink focus:border-accent focus:outline-none"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Templates Grid */}
      <div className="grid gap-4 sm:grid-cols-2">
        {filtered.slice(0, 30).map((item) => {
          const isCopied = copiedId === item.id;
          return (
            <div
              key={item.id}
              className="card-surface flex flex-col justify-between p-5 transition-all hover:border-accent/50"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-accent-soft px-2.5 py-1 font-mono text-[11.5px] font-semibold text-rock">
                      {item.id}
                    </span>
                    <span className="rounded-lg bg-surface-muted px-2.5 py-1 text-[11.5px] font-medium text-ink-muted">
                      {item.type}
                    </span>
                  </div>
                  <span className="text-[12px] text-ink-muted">
                    {item.cat}
                  </span>
                </div>

                <div className="line-clamp-2 text-[13px] text-ink-muted">
                  <strong className="text-ink">الطلب النموذجي: </strong>
                  {item.req}
                </div>

                <div className="line-clamp-4 rounded-xl border border-line bg-canvas p-3.5 font-letter text-[14px] leading-relaxed text-ink">
                  {item.out}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => handleCopy(item.id, item.out)}
                  className="btn-secondary flex h-10 items-center gap-2 rounded-xl px-3.5 text-[13.5px] font-semibold"
                >
                  {isCopied ? <Check className="h-5 w-5 text-accent" /> : <Copy className="h-5 w-5" />}
                  <span>{isCopied ? 'تم النسخ' : 'نسخ القالب'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onUseTemplate(item.req)}
                  className="btn-execute-3d flex h-10 items-center gap-1.5 rounded-xl px-4 text-[13.5px] font-bold"
                >
                  <span>استخدم الطلب في المحادثة</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
