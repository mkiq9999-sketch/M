import { useEffect, useMemo, useRef, useState } from 'react';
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
  History,
  BrainCircuit,
} from 'lucide-react';
import { LearningView } from './LearningView';
import {
  analyzeStaffDirectory,
  normalizeAndConfirmStaffDirectory,
} from '../lib/staffParser';
import {
  searchStaffEntries,
  searchVehicleRecords,
} from '../lib/unifiedSearch';
import type { StaffAuditEntry, StaffEntry, VehicleRecord } from '../types';

export interface StaffConfirmResult {
  ok: boolean;
  message?: string;
  error?: string;
  confirmedCount?: number;
  flaggedCount?: number;
}

interface StaffDirectoryViewProps {
  rawNames: string;
  onChangeNames: (value: string) => void;
  onConfirmAndAdopt?: (normalizedRaw: string) => Promise<StaffConfirmResult>;
  onAddStaffMember?: (payload: {
    name: string;
    employeeId: string;
  }) => Promise<{ ok: boolean; error?: string; member?: StaffEntry }>;
  onUpdateStaffMember?: (payload: {
    originalLineIndex: number;
    originalName: string;
    originalEmployeeId: string;
    name: string;
    employeeId: string;
  }) => Promise<{ ok: boolean; error?: string; member?: StaffEntry }>;
  onDeleteStaffMember?: (payload: {
    lineIndex: number;
    name: string;
    employeeId: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  staffUpdatedAt?: string;
  staffUpdatedByName?: string;
  staffAuditLog?: StaffAuditEntry[];
  canCreateStaff?: boolean;
  canUpdateStaff?: boolean;
  canDeleteStaff?: boolean;
  onResetDefault: () => void;
  vehicles: VehicleRecord[];
  initialSection?: 'staff' | 'vehicles' | 'learning';
  sectionNavNonce?: number;
  authHeaders?: Record<string, string> | ((withJson?: boolean) => Record<string, string>);
  isOwner?: boolean;
  onCreateVehicle: (payload: {
    plateNumber: string;
    vehicleType: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string; vehicle?: VehicleRecord }>;
  onUpdateVehicle: (
    id: string,
    payload: { plateNumber: string; vehicleType: string; notes?: string },
  ) => Promise<{ ok: boolean; error?: string; vehicle?: VehicleRecord }>;
  onDeleteVehicle: (id: string) => Promise<{ ok: boolean; error?: string }>;
  canCreateVehicle?: boolean;
  canUpdateVehicle?: boolean;
  canDeleteVehicle?: boolean;
}

export function StaffDirectoryView({
  rawNames,
  onChangeNames,
  onConfirmAndAdopt,
  onAddStaffMember,
  onUpdateStaffMember,
  onDeleteStaffMember,
  staffUpdatedAt = '',
  staffUpdatedByName = '',
  staffAuditLog = [],
  canCreateStaff = false,
  canUpdateStaff = false,
  canDeleteStaff = false,
  onResetDefault,
  vehicles,
  initialSection = 'staff',
  sectionNavNonce = 0,
  authHeaders,
  isOwner = false,
  onCreateVehicle,
  onUpdateVehicle,
  onDeleteVehicle,
  canCreateVehicle = false,
  canUpdateVehicle = false,
  canDeleteVehicle = false,
}: StaffDirectoryViewProps) {
  const [section, setSection] = useState<'staff' | 'vehicles' | 'learning'>(initialSection);
  const [mode, setMode] = useState<'table' | 'edit'>('table');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'confirmed' | 'review'>('all');
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffStatus, setStaffStatus] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  // Manual Staff Member CRUD state
  const [staffNameInput, setStaffNameInput] = useState('');
  const [staffIdInput, setStaffIdInput] = useState('');
  const [editingMember, setEditingMember] = useState<StaffEntry | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [showAuditLog, setShowAuditLog] = useState(false);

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
  const staffFormRef = useRef<HTMLElement | null>(null);
  const vehicleFormRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (sectionNavNonce > 0) {
      setSection(initialSection);
    }
  }, [initialSection, sectionNavNonce]);

  const analysis = useMemo(() => analyzeStaffDirectory(rawNames), [rawNames]);
  const entries = analysis.entries;
  const reviewCount = analysis.reviewCount;
  const confirmedCount = analysis.confirmedCount;

  async function handleConfirmAndAdopt() {
    if (!entries.length) {
      setStaffStatus({
        kind: 'error',
        text: 'لا توجد سجلات منتسبين لاعتمادها. أدخل أو استورد قائمة المنتسبين أولاً.',
      });
      return;
    }

    const normalized = normalizeAndConfirmStaffDirectory(rawNames);
    setStaffBusy(true);
    setStaffStatus(null);
    try {
      if (onConfirmAndAdopt) {
        const res = await onConfirmAndAdopt(normalized.normalizedRaw);
        if (!res.ok) {
          setStaffStatus({
            kind: 'error',
            text: res.error || 'تعذّر اعتماد وحفظ الدليل في قاعدة البيانات.',
          });
          return;
        }
        const summaryParts = [
          `تم تأكيد واعتماد (${normalized.confirmedCount}) منتسباً وتحديث جميع الأقسام`,
        ];
        if (normalized.flaggedCount > 0) {
          const detailParts: string[] = [];
          if (normalized.analysis.duplicateIds.length > 0) {
            detailParts.push(
              `أرقام مكررة: ${normalized.analysis.duplicateIds.join('، ')}`,
            );
          }
          if (normalized.analysis.missingIdCount > 0) {
            detailParts.push(
              `بدون رقم وظيفي: ${normalized.analysis.missingIdCount}`,
            );
          }
          if (normalized.analysis.truncatedCount > 0) {
            detailParts.push(
              `أسماء مبتورة: ${normalized.analysis.truncatedCount}`,
            );
          }
          summaryParts.push(
            `وأُبقيت (${normalized.flaggedCount}) سجلات قيد المراجعة (${detailParts.join(' · ')}) دون تخمين أو تعديل غير مؤكد`,
          );
        }
        setStaffStatus({
          kind: 'success',
          text: res.message || `${summaryParts.join('، ')}.`,
        });
      } else {
        onChangeNames(normalized.normalizedRaw);
        setStaffStatus({
          kind: 'success',
          text: `تم توحيد واعتماد (${normalized.confirmedCount}) منتسباً محلياً.`,
        });
      }
    } finally {
      setStaffBusy(false);
    }
  }

  function resetStaffMemberForm() {
    setStaffNameInput('');
    setStaffIdInput('');
    setEditingMember(null);
  }

  function startEditStaffMember(entry: StaffEntry) {
    setEditingMember(entry);
    setStaffNameInput(entry.name);
    setStaffIdInput(entry.employeeId);
    setConfirmDeleteKey(null);
    setStaffStatus(null);
    window.requestAnimationFrame(() => {
      staffFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function formatAuditDate(iso: string): string {
    if (!iso) return '—';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString('ar-IQ', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  async function handleSaveStaffMember(e: FormEvent) {
    e.preventDefault();
    const name = staffNameInput.trim();
    const employeeId = staffIdInput.trim();

    if (!name) {
      setStaffStatus({ kind: 'error', text: 'أدخل الاسم الكامل للمنتسب أولاً.' });
      return;
    }

    setStaffBusy(true);
    setStaffStatus(null);
    try {
      if (editingMember) {
        if (!onUpdateStaffMember) {
          setStaffStatus({ kind: 'error', text: 'تعديل السجلات غير متاح حالياً.' });
          return;
        }
        const res = await onUpdateStaffMember({
          originalLineIndex: editingMember.lineIndex,
          originalName: editingMember.name,
          originalEmployeeId: editingMember.employeeId,
          name,
          employeeId,
        });
        if (!res.ok) {
          setStaffStatus({
            kind: 'error',
            text: res.error || 'تعذّر حفظ تعديل المنتسب.',
          });
          return;
        }
        setStaffStatus({
          kind: 'success',
          text: `تم حفظ تعديل المنتسب (${name}) في قاعدة البيانات وتحديث جميع الأقسام.`,
        });
        resetStaffMemberForm();
      } else {
        if (!onAddStaffMember) {
          setStaffStatus({ kind: 'error', text: 'إضافة السجلات غير متاحة حالياً.' });
          return;
        }
        const res = await onAddStaffMember({ name, employeeId });
        if (!res.ok) {
          setStaffStatus({
            kind: 'error',
            text: res.error || 'تعذّرت إضافة المنتسب إلى قاعدة البيانات.',
          });
          return;
        }
        setStaffStatus({
          kind: 'success',
          text: employeeId
            ? `تمت إضافة المنتسب (${name}) بالرقم الوظيفي (${employeeId}) إلى الدليل المعتمد وتحديث جميع الأقسام.`
            : `تمت إضافة المنتسب (${name}) بوسم «بدون رقم وظيفي» دون تخمين رقم، وتحديث جميع الأقسام.`,
        });
        resetStaffMemberForm();
      }
    } finally {
      setStaffBusy(false);
    }
  }

  async function handleConfirmDeleteStaffMember(entry: StaffEntry) {
    if (!onDeleteStaffMember) return;
    setStaffBusy(true);
    setStaffStatus(null);
    try {
      const res = await onDeleteStaffMember({
        lineIndex: entry.lineIndex,
        name: entry.name,
        employeeId: entry.employeeId,
      });
      if (!res.ok) {
        setStaffStatus({
          kind: 'error',
          text: res.error || 'تعذّر حذف السجل من الدليل المعتمد.',
        });
        return;
      }
      if (editingMember && editingMember.lineIndex === entry.lineIndex) {
        resetStaffMemberForm();
      }
      setConfirmDeleteKey(null);
      setStaffStatus({
        kind: 'success',
        text: `تم حذف المنتسب (${entry.name}) من الدليل المعتمد وتسجيل العملية في سجل التعديلات.`,
      });
    } finally {
      setStaffBusy(false);
    }
  }

  const filtered = useMemo(
    () =>
      searchStaffEntries(entries, search, {
        limit: Infinity,
        statusFilter: filter,
        includeAllWhenEmpty: true,
        matchStatus: true,
      }),
    [entries, search, filter],
  );

  const filteredVehicles = useMemo(
    () =>
      searchVehicleRecords(vehicles, vehSearch, {
        limit: Infinity,
        includeAllWhenEmpty: true,
        includeNotes: true,
      }),
    [vehicles, vehSearch],
  );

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
    window.requestAnimationFrame(() => {
      vehicleFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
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
      const res = await onDeleteVehicle(id);
      if (res.ok) {
        if (editingVehicleId === id) resetVehicleForm();
        setConfirmDeleteId(null);
        setVehSuccess('تم حذف العجلة من السجل الرسمي.');
      } else {
        setVehError(res.error || 'تعذّر حذف العجلة من السجل.');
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

          <button
            type="button"
            role="tab"
            aria-selected={section === 'learning'}
            onClick={() => setSection('learning')}
            className={`flex h-11 items-center gap-2 px-5 text-[15px] font-bold ${
              section === 'learning' ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <BrainCircuit className="h-5 w-5" />
            <span>التعلم والتحسين</span>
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

      {section === 'learning' ? (
        <LearningView authHeaders={authHeaders} isOwner={isOwner} />
      ) : section === 'vehicles' ? (
        <div className="space-y-5">
          <div>
            <h1 className="text-[20px] font-bold text-ink">
              قاعدة بيانات عجلات القسم المركزية
            </h1>
            <p className="mt-0.5 text-[13.5px] text-ink-muted">
              تُحفظ هذه القائمة في قاعدة البيانات المركزية (SQLite) وتُعتمد فوراً في قالب «الإيفادات» والمساعد الذكي للتعرف التلقائي على نوع العجلة من رقمها.
            </p>
          </div>

          {/* Add / Edit Vehicle Card */}
          {(canCreateVehicle || editingVehicleId) && (
          <section ref={vehicleFormRef} className="card-surface p-5">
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
          )}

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
                      {(canUpdateVehicle || canDeleteVehicle) && (
                        <th className="w-40 px-4 py-2.5 text-center">إجراءات</th>
                      )}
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
                        {(canUpdateVehicle || canDeleteVehicle) && (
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
                                {canUpdateVehicle && (
                                  <button
                                    type="button"
                                    onClick={() => startEditVehicle(v)}
                                    title="تعديل"
                                    aria-label={`تعديل العجلة ${v.plateNumber}`}
                                    className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg"
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </button>
                                )}
                                {canDeleteVehicle && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(v.id)}
                                    title="حذف"
                                    aria-label={`حذف العجلة ${v.plateNumber}`}
                                    className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg text-danger-ink"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                        )}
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
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[20px] font-bold text-ink">
                قائمة الأسماء والأرقام الوظيفية المعتمدة
              </h1>
              <p className="mt-0.5 text-[13.5px] text-ink-muted">
                الإجمالي:{' '}
                <span className="font-mono tabular-nums">{entries.length}</span> منتسب
                {' · '}
                مؤكد ومعتمد:{' '}
                <span className="font-mono font-semibold text-accent tabular-nums">
                  {confirmedCount}
                </span>
                {reviewCount > 0 && (
                  <>
                    {' · '}
                    <span className="font-medium text-warn-ink">
                      للمراجعة:{' '}
                      <span className="font-mono tabular-nums">{reviewCount}</span>
                      {analysis.duplicateIds.length > 0 &&
                        ` (مكرر: ${analysis.duplicateIds.length})`}
                      {analysis.missingIdCount > 0 &&
                        ` (بدون رقم: ${analysis.missingIdCount})`}
                      {analysis.truncatedCount > 0 &&
                        ` (مبتور: ${analysis.truncatedCount})`}
                    </span>
                  </>
                )}
              </p>
              {(staffUpdatedAt || staffUpdatedByName) && (
                <p className="mt-1 text-[12.5px] text-ink-muted">
                  آخر تعديل:{' '}
                  <span className="font-medium text-ink">
                    {formatAuditDate(staffUpdatedAt)}
                  </span>
                  {staffUpdatedByName && (
                    <>
                      {' · '}بواسطة:{' '}
                      <span className="font-medium text-ink">{staffUpdatedByName}</span>
                    </>
                  )}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAuditLog((prev) => !prev)}
                className="btn-secondary flex h-11 items-center gap-1.5 px-3.5 text-[13.5px] font-semibold"
              >
                <History className="h-4 w-4" />
                <span>سجل التعديلات ({staffAuditLog.length})</span>
              </button>

              <button
                type="button"
                disabled={staffBusy || entries.length === 0}
                onClick={handleConfirmAndAdopt}
                className="primary-action flex h-11 items-center gap-2 px-4 text-[14px] font-bold disabled:opacity-50"
              >
                <CheckCircle2 className="h-5 w-5" />
                <span>
                  {staffBusy
                    ? 'جارٍ الاعتماد...'
                    : 'اعتماد وتأكيد البيانات في جميع الأقسام'}
                </span>
              </button>
            </div>
          </div>

          {staffStatus && (
            <div
              role={staffStatus.kind === 'error' ? 'alert' : 'status'}
              className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-[13.5px] font-semibold ${
                staffStatus.kind === 'error'
                  ? 'border-danger-ink/40 bg-danger-surface text-danger-ink'
                  : 'border-accent/35 bg-accent-soft text-accent'
              }`}
            >
              {staffStatus.kind === 'error' ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{staffStatus.text}</span>
            </div>
          )}

          {showAuditLog && (
            <section className="card-surface overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-4 py-3 sm:px-5">
                <h2 className="text-[15px] font-bold text-rock">
                  سجل التعديلات السابقة على دليل المنتسبين
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAuditLog(false)}
                  className="btn-secondary px-2.5 py-1 text-[12.5px]"
                >
                  إغلاق
                </button>
              </div>
              {staffAuditLog.length === 0 ? (
                <div className="px-5 py-6 text-center text-[13.5px] text-ink-muted">
                  لا توجد تعديلات مسجّلة حتى الآن.
                </div>
              ) : (
                <div className="max-h-64 divide-y divide-line overflow-auto">
                  {staffAuditLog.map((log) => (
                    <div key={log.id} className="px-4 py-2.5 text-[13px] sm:px-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-ink">{log.summary}</span>
                        <span className="text-[12px] text-ink-muted">
                          {log.actorName} · {formatAuditDate(log.createdAt)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {mode === 'table' ? (
            <div className="space-y-4">
              {(canCreateStaff || editingMember) && (
                <section ref={staffFormRef} className="card-surface p-4 sm:p-5">
                  <h2 className="mb-3 text-[15.5px] font-bold text-rock">
                    {editingMember
                      ? `تعديل بيانات المنتسب: ${editingMember.name}`
                      : 'إضافة منتسب جديد إلى الدليل المعتمد'}
                  </h2>
                  <form
                    onSubmit={handleSaveStaffMember}
                    className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end"
                  >
                    <div className="md:col-span-6">
                      <label
                        htmlFor="staff-member-name"
                        className="mb-1.5 block text-[13.5px] font-bold text-rock"
                      >
                        الاسم الرباعي الكامل <span className="text-danger-ink">*</span>
                      </label>
                      <input
                        id="staff-member-name"
                        type="text"
                        value={staffNameInput}
                        onChange={(e) => setStaffNameInput(e.target.value)}
                        placeholder="أدخل الاسم الرباعي كما في السجل الرسمي..."
                        className="h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-[14.5px] font-medium text-ink focus:border-accent focus:outline-none"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label
                        htmlFor="staff-member-id"
                        className="mb-1.5 block text-[13.5px] font-bold text-rock"
                      >
                        الرقم الوظيفي (اختياري)
                      </label>
                      <input
                        id="staff-member-id"
                        type="text"
                        inputMode="numeric"
                        value={staffIdInput}
                        onChange={(e) => setStaffIdInput(e.target.value)}
                        placeholder="يُترك فارغاً إذا غير متوفر"
                        className="h-11 w-full rounded-xl border border-line bg-canvas px-3.5 font-mono text-[14.5px] text-ink focus:border-accent focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2 md:col-span-3">
                      <button
                        type="submit"
                        disabled={staffBusy}
                        className="primary-action flex h-11 flex-1 items-center justify-center gap-1.5 px-4 text-[14px] font-bold disabled:opacity-50"
                      >
                        {editingMember ? (
                          <>
                            <Check className="h-4 w-4" />
                            <span>حفظ التعديل</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" />
                            <span>إضافة</span>
                          </>
                        )}
                      </button>
                      {editingMember && (
                        <button
                          type="button"
                          onClick={resetStaffMemberForm}
                          title="إلغاء التعديل"
                          aria-label="إلغاء التعديل"
                          className="btn-secondary flex h-11 items-center justify-center gap-1 px-3 text-[13.5px]"
                        >
                          <X className="h-4 w-4" />
                          <span>إلغاء</span>
                        </button>
                      )}
                    </div>
                  </form>
                </section>
              )}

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
                          {(canUpdateStaff || canDeleteStaff) && (
                            <th className="w-40 px-4 py-2.5 text-center">إجراءات</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {filtered.map((entry, idx) => {
                          const rowKey = `${entry.lineIndex}-${entry.employeeId}-${entry.name}`;
                          return (
                            <tr
                              key={rowKey}
                              className={`transition-colors hover:bg-accent-soft/40 ${
                                entry.needsReview ? 'bg-warn-surface/55' : ''
                              }`}
                            >
                              <td className="px-4 py-2.5 text-center font-mono text-[12px] text-ink-muted tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="min-w-[200px] whitespace-normal break-words px-4 py-2.5 font-medium leading-snug text-ink">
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
                              {(canUpdateStaff || canDeleteStaff) && (
                                <td className="px-4 py-2.5">
                                  <div className="flex items-center justify-center gap-1.5">
                                    {confirmDeleteKey === rowKey ? (
                                      <>
                                        <button
                                          type="button"
                                          disabled={staffBusy}
                                          onClick={() => handleConfirmDeleteStaffMember(entry)}
                                          className="rounded-lg border border-danger-ink/40 bg-danger-surface px-2.5 py-1 text-[12px] font-bold text-danger-ink"
                                        >
                                          تأكيد الحذف
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteKey(null)}
                                          className="btn-secondary px-2 py-1 text-[12px]"
                                        >
                                          إلغاء
                                        </button>
                                      </>
                                    ) : (
                                      <>
                                        {canUpdateStaff && (
                                          <button
                                            type="button"
                                            onClick={() => startEditStaffMember(entry)}
                                            title="تعديل"
                                            aria-label={`تعديل المنتسب ${entry.name}`}
                                            className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg"
                                          >
                                            <Pencil className="h-4 w-4" />
                                          </button>
                                        )}
                                        {canDeleteStaff && (
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteKey(rowKey)}
                                            title="حذف"
                                            aria-label={`حذف المنتسب ${entry.name}`}
                                            className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg text-danger-ink"
                                          >
                                            <Trash2 className="h-4 w-4" />
                                          </button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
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
                تُقبل الصيغ: «الاسم | الرقم | الحالة» أو «الاسم / الرقم الوظيفي (الرقم)». عند الضغط على «اعتماد وتأكيد البيانات في جميع الأقسام» تُحفظ السجلات المؤكدة في SQLite وتُعمَّم فوراً على المساعد الذكي والإيفادات والإجازات والتأييدات والقوالب الديناميكية والصادر، بينما تبقى الأرقام المكررة أو الناقصة أو الأسماء المبتورة موسومة للمراجعة دون تخمين.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
