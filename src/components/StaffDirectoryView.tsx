import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Search,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Truck,
  Users,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
} from 'lucide-react';
import { normAr, parseStaffList } from '../lib/retrieval';
import type { VehicleRecord } from '../types';

interface StaffDirectoryViewProps {
  rawNames: string;
  onChangeNames: (value: string) => void;
  onResetDefault: () => void;
  vehicles: VehicleRecord[];
  initialSection?: 'staff' | 'vehicles';
  sectionNavNonce?: number;
  onCreateVehicle: (payload: {
    plateNumber: string;
    vehicleType: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string; vehicle?: VehicleRecord }>;
  onUpdateVehicle: (
    id: string,
    payload: { plateNumber: string; vehicleType: string; notes?: string },
  ) => Promise<{ ok: boolean; error?: string; vehicle?: VehicleRecord }>;
  onDeleteVehicle: (id: string) => Promise<boolean>;
}

export function StaffDirectoryView({
  rawNames,
  onChangeNames,
  onResetDefault,
  vehicles,
  initialSection = 'staff',
  sectionNavNonce = 0,
  onCreateVehicle,
  onUpdateVehicle,
  onDeleteVehicle,
}: StaffDirectoryViewProps) {
  const [section, setSection] = useState<'staff' | 'vehicles'>(initialSection);
  const [mode, setMode] = useState<'table' | 'edit'>('table');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'confirmed' | 'review'>('all');

  // Vehicles section state
  const [vehSearch, setVehSearch] = useState('');
  const [plateInput, setPlateInput] = useState('');
  const [typeInput, setTypeInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [vehBusy, setVehBusy] = useState(false);
  const [vehError, setVehError] = useState('');
  const [vehSuccess, setVehSuccess] = useState('');

  useEffect(() => {
    if (sectionNavNonce > 0) {
      setSection(initialSection);
    }
  }, [initialSection, sectionNavNonce]);

  const entries = useMemo(() => parseStaffList(rawNames), [rawNames]);
  const reviewCount = useMemo(
    () => entries.filter((e) => e.needsReview).length,
    [entries],
  );
  const confirmedCount = entries.length - reviewCount;

  const filtered = useMemo(() => {
    const q = normAr(search);
    return entries.filter((e) => {
      if (filter === 'review' && !e.needsReview) return false;
      if (filter === 'confirmed' && e.needsReview) return false;
      if (!q) return true;
      return (
        normAr(e.name).includes(q) ||
        e.employeeId.includes(search.trim()) ||
        normAr(e.status).includes(q)
      );
    });
  }, [entries, search, filter]);

  const filteredVehicles = useMemo(() => {
    const q = normAr(vehSearch);
    if (!q) return vehicles;
    return vehicles.filter(
      (v) =>
        normAr(v.plateNumber).includes(q) ||
        normAr(v.vehicleType).includes(q) ||
        normAr(v.notes || '').includes(q),
    );
  }, [vehicles, vehSearch]);

  function resetVehicleForm() {
    setPlateInput('');
    setTypeInput('');
    setNotesInput('');
    setEditingVehicleId(null);
    setVehError('');
  }

  function startEditVehicle(v: VehicleRecord) {
    setEditingVehicleId(v.id);
    setPlateInput(v.plateNumber);
    setTypeInput(v.vehicleType);
    setNotesInput(v.notes || '');
    setVehError('');
    setVehSuccess('');
  }

  async function handleSaveVehicle(e: FormEvent) {
    e.preventDefault();
    const plateNumber = plateInput.trim();
    const vehicleType = typeInput.trim();
    const notes = notesInput.trim();

    if (!plateNumber || !vehicleType) {
      setVehError('أدخل رقم العجلة ونوع العجلة أولاً.');
      return;
    }

    setVehBusy(true);
    setVehError('');
    setVehSuccess('');
    try {
      const res = editingVehicleId
        ? await onUpdateVehicle(editingVehicleId, {
            plateNumber,
            vehicleType,
            notes: notes || undefined,
          })
        : await onCreateVehicle({
            plateNumber,
            vehicleType,
            notes: notes || undefined,
          });

      if (!res.ok) {
        setVehError(res.error || 'تعذّر حفظ بيانات العجلة.');
        return;
      }

      setVehSuccess(
        editingVehicleId
          ? `تم تحديث بيانات العجلة (${plateNumber}) بنجاح.`
          : `تمت إضافة العجلة (${plateNumber}) إلى قاعدة بيانات القسم.`,
      );
      resetVehicleForm();
    } finally {
      setVehBusy(false);
    }
  }

  async function handleConfirmDeleteVehicle(id: string) {
    setVehBusy(true);
    setVehError('');
    setVehSuccess('');
    try {
      const ok = await onDeleteVehicle(id);
      if (ok) {
        if (editingVehicleId === id) resetVehicleForm();
        setConfirmDeleteId(null);
        setVehSuccess('تم حذف العجلة من السجل.');
      } else {
        setVehError('تعذّر حذف العجلة من السجل.');
      }
    } finally {
      setVehBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Top Section Switcher: Staff Directory vs Central Section Vehicles Registry */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="أقسام المراجع المركزية"
          className="flex flex-wrap items-center gap-2.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === 'staff'}
            onClick={() => setSection('staff')}
            className={`flex h-11 items-center gap-2 px-5 text-[15px] font-bold ${
              section === 'staff' ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <Users className="h-5 w-5" />
            <span>دليل المنتسبين ({entries.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={section === 'vehicles'}
            onClick={() => setSection('vehicles')}
            className={`flex h-11 items-center gap-2 px-5 text-[15px] font-bold ${
              section === 'vehicles' ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <Truck className="h-5 w-5" />
            <span>عجلات القسم ({vehicles.length})</span>
          </button>
        </div>

        {section === 'staff' && (
          <div className="flex rounded-lg border border-line bg-surface p-0.5">
            <button
              type="button"
              onClick={() => setMode('table')}
              className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
                mode === 'table'
                  ? 'bg-accent text-on-primary'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              عرض الجدول
            </button>
            <button
              type="button"
              onClick={() => setMode('edit')}
              className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
                mode === 'edit'
                  ? 'bg-accent text-on-primary'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              تحرير النص
            </button>
          </div>
        )}
      </div>

      {section === 'vehicles' ? (
        <div className="space-y-5">
          <div>
            <h1 className="text-[20px] font-bold text-ink">
              قاعدة بيانات عجلات القسم المركزية
            </h1>
            <p className="mt-0.5 text-[13.5px] text-ink-muted">
              تُستخدم هذه القائمة للتعرف التلقائي على نوع العجلة عند كتابة رقمها داخل قالب «الإيفادات».
              القاعدة تبدأ فارغة لتُدخل فيها بيانات عجلات القسم الحقيقية مباشرة.
            </p>
          </div>

          {/* Add / Edit Vehicle Card */}
          <section className="card-surface p-5">
            <h2 className="mb-3.5 text-[16.5px] font-bold text-rock">
              {editingVehicleId ? 'تعديل بيانات عجلة مسجلة' : 'إضافة عجلة جديدة إلى السجل'}
            </h2>

            {vehError && (
              <div
                role="alert"
                className="mb-3.5 rounded-xl border border-danger-ink/40 bg-danger-surface px-4 py-2.5 text-[14px] font-bold text-danger-ink"
              >
                {vehError}
              </div>
            )}

            {vehSuccess && (
              <div
                role="status"
                className="mb-3.5 flex items-center gap-2 rounded-xl border border-accent/35 bg-accent-soft px-4 py-2.5 text-[14px] font-bold text-accent"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{vehSuccess}</span>
              </div>
            )}

            <form
              onSubmit={handleSaveVehicle}
              className="grid grid-cols-1 gap-3.5 md:grid-cols-12 md:items-end"
            >
              <div className="md:col-span-3">
                <label
                  htmlFor="vehicle-plate-input"
                  className="mb-1.5 block text-[14px] font-bold text-rock"
                >
                  رقم العجلة <span className="text-danger-ink">*</span>
                </label>
                <input
                  id="vehicle-plate-input"
                  type="text"
                  value={plateInput}
                  onChange={(e) => {
                    setPlateInput(e.target.value);
                    if (vehError) setVehError('');
                  }}
                  placeholder="أدخل رقم العجلة..."
                  className="h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-[15px] font-semibold text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <div className="md:col-span-4">
                <label
                  htmlFor="vehicle-type-input"
                  className="mb-1.5 block text-[14px] font-bold text-rock"
                >
                  نوع العجلة <span className="text-danger-ink">*</span>
                </label>
                <input
                  id="vehicle-type-input"
                  type="text"
                  value={typeInput}
                  onChange={(e) => {
                    setTypeInput(e.target.value);
                    if (vehError) setVehError('');
                  }}
                  placeholder="أدخل نوع العجلة..."
                  className="h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-[15px] font-semibold text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor="vehicle-notes-input"
                  className="mb-1.5 block text-[14px] font-bold text-rock"
                >
                  ملاحظات (اختياري)
                </label>
                <input
                  id="vehicle-notes-input"
                  type="text"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="ملاحظات إضافية..."
                  className="h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-[14.5px] text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 md:col-span-2">
                <button
                  type="submit"
                  disabled={vehBusy}
                  className="primary-action flex h-11 flex-1 items-center justify-center gap-1.5 px-4 text-[14.5px] font-bold disabled:opacity-50"
                >
                  {editingVehicleId ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>حفظ</span>
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" />
                      <span>إضافة</span>
                    </>
                  )}
                </button>
                {editingVehicleId && (
                  <button
                    type="button"
                    onClick={resetVehicleForm}
                    title="إلغاء التعديل"
                    aria-label="إلغاء التعديل"
                    className="btn-secondary flex h-11 w-11 items-center justify-center"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </form>
          </section>

          {/* Registered Vehicles Table */}
          <section className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
              <div className="relative min-w-[220px] max-w-md flex-1">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  value={vehSearch}
                  onChange={(e) => setVehSearch(e.target.value)}
                  placeholder="ابحث برقم العجلة أو نوعها..."
                  className="h-11 w-full rounded-xl border border-line bg-canvas pr-11 pl-3.5 text-[14.5px] text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
                />
              </div>

              <span className="text-[13.5px] font-semibold text-ink-muted">
                إجمالي العجلات المسجلة:{' '}
                <span className="font-mono text-rock tabular-nums">{vehicles.length}</span>
              </span>
            </div>

            {vehicles.length === 0 ? (
              <div className="px-5 py-12 text-center text-[14.5px] text-ink-muted">
                لا توجد عجلات مسجلة حالياً في قاعدة بيانات القسم. أضف بيانات العجلات الحقيقية أعلاه ليتم التعرف عليها تلقائياً داخل قالب «الإيفادات».
              </div>
            ) : filteredVehicles.length === 0 ? (
              <div className="px-5 py-10 text-center text-[14px] text-ink-muted">
                لا توجد عجلة مطابقة لعبارة البحث الحالية.
              </div>
            ) : (
              <div className="max-h-[480px] overflow-auto">
                <table className="w-full text-right text-[14px]">
                  <thead className="sticky top-0 z-10 border-b border-line bg-surface-muted text-[12.5px] font-bold text-ink-muted">
                    <tr>
                      <th className="w-12 px-4 py-2.5 text-center">#</th>
                      <th className="px-4 py-2.5">رقم العجلة</th>
                      <th className="px-4 py-2.5">نوع العجلة</th>
                      <th className="px-4 py-2.5">ملاحظات</th>
                      <th className="w-40 px-4 py-2.5 text-center">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filteredVehicles.map((v, idx) => (
                      <tr key={v.id} className="transition-colors hover:bg-accent-soft/35">
                        <td className="px-4 py-2.5 text-center font-mono text-[12.5px] text-ink-muted tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-2.5 font-bold text-rock">
                          {v.plateNumber}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-ink">
                          {v.vehicleType}
                        </td>
                        <td className="px-4 py-2.5 text-[13px] text-ink-muted">
                          {v.notes || '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center justify-center gap-1.5">
                            {confirmDeleteId === v.id ? (
                              <>
                                <button
                                  type="button"
                                  disabled={vehBusy}
                                  onClick={() => handleConfirmDeleteVehicle(v.id)}
                                  className="rounded-lg border border-danger-ink/40 bg-danger-surface px-2.5 py-1 text-[12.5px] font-bold text-danger-ink"
                                >
                                  تأكيد الحذف
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="btn-secondary px-2 py-1 text-[12.5px]"
                                >
                                  إلغاء
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEditVehicle(v)}
                                  title="تعديل"
                                  aria-label={`تعديل العجلة ${v.plateNumber}`}
                                  className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(v.id)}
                                  title="حذف"
                                  aria-label={`حذف العجلة ${v.plateNumber}`}
                                  className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg text-danger-ink"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : (
        <>
          <div>
            <h1 className="text-[20px] font-bold text-ink">
              قائمة الأسماء والأرقام الوظيفية المعتمدة
            </h1>
            <p className="mt-0.5 text-[13.5px] text-ink-muted">
              الإجمالي:{' '}
              <span className="font-mono tabular-nums">{entries.length}</span> منتسب
              {' · '}
              مؤكد:{' '}
              <span className="font-mono tabular-nums">{confirmedCount}</span>
              {reviewCount > 0 && (
                <>
                  {' · '}
                  <span className="font-medium text-warn-ink">
                    للمراجعة (رقم مكرر):{' '}
                    <span className="font-mono tabular-nums">{reviewCount}</span>
                  </span>
                </>
              )}
            </p>
          </div>

          {mode === 'table' ? (
            <section className="card-surface overflow-hidden">
              {/* Search and filter bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
                <div className="relative min-w-[220px] max-w-md flex-1">
                  <Search className="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="ابحث بالاسم أو الرقم الوظيفي..."
                    className="h-11 w-full rounded-xl border border-line bg-canvas pr-11 pl-3.5 text-[14.5px] text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-4 text-[13px]">
                  {(
                    [
                      { id: 'all', label: `الكل (${entries.length})` },
                      { id: 'confirmed', label: `مؤكد (${confirmedCount})` },
                      { id: 'review', label: `للمراجعة (${reviewCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilter(tab.id)}
                      className={`border-b-2 pb-1 font-medium transition-colors tabular-nums ${
                        filter === tab.id
                          ? 'border-accent text-accent'
                          : 'border-transparent text-ink-muted hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {filtered.length === 0 ? (
                <div className="px-5 py-10 text-center text-[13.5px] text-ink-muted">
                  لا توجد نتائج مطابقة للبحث الحالي.
                </div>
              ) : (
                <div className="max-h-[580px] overflow-auto">
                  <table className="w-full text-right text-[13.5px]">
                    <thead className="sticky top-0 z-10 border-b border-line bg-surface-muted text-[12px] font-semibold text-ink-muted">
                      <tr>
                        <th className="w-12 px-4 py-2.5 text-center">#</th>
                        <th className="px-4 py-2.5">الاسم الكامل</th>
                        <th className="w-32 px-4 py-2.5 text-left">الرقم الوظيفي</th>
                        <th className="w-40 px-4 py-2.5">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {filtered.map((entry, idx) => (
                        <tr
                          key={`${entry.lineIndex}-${entry.employeeId}`}
                          className={`transition-colors hover:bg-accent-soft/40 ${
                            entry.needsReview ? 'bg-warn-surface/55' : ''
                          }`}
                        >
                          <td className="px-4 py-2.5 text-center font-mono text-[12px] text-ink-muted tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-ink">
                            {entry.name}
                          </td>
                          <td className="px-4 py-2.5 text-left font-mono text-[13px] text-ink tabular-nums">
                            {entry.employeeId || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-[12.5px]">
                            {entry.needsReview ? (
                              <span className="inline-flex items-center gap-1.5 font-medium text-warn-ink">
                                <AlertTriangle className="h-[18px] w-[18px] shrink-0" />
                                <span>
                                  {entry.status === 'تحقق_الرقم_مكرر'
                                    ? 'تحقق (رقم مكرر)'
                                    : entry.status}
                                </span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-accent">
                                <CheckCircle2 className="h-[18px] w-[18px] shrink-0" />
                                <span>{entry.status}</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : (
            <section className="card-surface p-4 sm:p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="staff-textarea"
                  className="text-[13.5px] font-semibold text-ink"
                >
                  سطر لكل منتسب بالصيغة: الاسم الرباعي | الرقم الوظيفي | الحالة
                </label>
                <button
                  type="button"
                  onClick={onResetDefault}
                  className="btn-secondary flex h-10 items-center gap-2 rounded-xl px-4 text-[13.5px] font-semibold"
                >
                  <RotateCcw className="h-5 w-5" />
                  <span>استعادة القائمة الأصلية</span>
                </button>
              </div>
              <textarea
                id="staff-textarea"
                value={rawNames}
                onChange={(e) => onChangeNames(e.target.value)}
                rows={18}
                className="w-full resize-y rounded-lg border border-line bg-canvas px-3.5 py-3 font-mono text-[13px] leading-relaxed text-ink focus:border-accent focus:outline-none"
              />
              <p className="mt-2.5 text-[12.5px] text-ink-muted">
                تُحفظ التعديلات تلقائياً في هذا المتصفح. الأسطر الموسومة بـ «تحقق_الرقم_مكرر» لن يستخدم المساعد رقمها وسيسألك عنها.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
