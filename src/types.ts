export type ActiveView =
  | 'compose'
  | 'leaves'
  | 'outgoingAction'
  | 'bookTemplates'
  | 'staff'
  | 'memory'
  | 'templates'
  | 'knowledge'
  | 'log'
  | 'theme'
  | 'settings';

export type WorkspaceTask =
  | 'assistant'
  | 'daily_position'
  | 'leaves'
  | 'mobashara'
  | 'dispatch'
  | 'outgoing_action'
  | 'endorsements';

export type RequestMode = 'write' | 'fix';

export type ProcessingMode = 'auto' | 'manual';

export type QuickActionId = 'analyze' | 'proofread' | 'extract' | 'refine' | 'types';

export type ColorStyleMode = 'calm' | 'vivid';
export type UiDensityMode = 'comfortable' | 'compact';
export type SidebarWidthMode = 'compact' | 'normal' | 'wide';
export type ContentWidthMode = 'narrow' | 'balanced' | 'wide';

export interface CustomThemeConfig {
  isDark: boolean;
  accentColor: string;
  bgColor: string; // '' means default
  textColor: string; // '' means default
  fieldBgColor: string; // '' means default
  fieldBorderColor: string; // '' means default
  buttonColor: string; // '' means default
  buttonTextColor: string; // '' means default
  colorStyle: ColorStyleMode;
  fontFamily: string;
  fontSize: number; // custom px (12..24)
  inputFontSize: number; // custom px (12..24)
  density: UiDensityMode;
  sidebarWidth: SidebarWidthMode;
  contentWidth: ContentWidthMode;
  cardRadius: string; // e.g. '0px'..'32px' or rem
  lineHeight: number; // custom (1.3..2.4)
  showSecondaryInfo: boolean;
  showSidebarClock: boolean;
  showNavCounts: boolean;
  presetId?: string;
}

export interface ExampleItem {
  id: string;
  cat: string;
  type: string;
  req: string;
  out: string;
  boost?: number;
  source?: 'نموذج' | 'تصحيح';
}

export interface PatternEntry {
  n: number;
  phrases: string[];
}

export type PatternMap = Record<string, PatternEntry>;

export interface ScoredExample {
  i: number;
  sim: number;
  catMatch: boolean;
  score: number;
  item: ExampleItem;
}

export interface CorrectionRecord {
  id: string;
  time: string;
  cat: string;
  type: string;
  request: string;
  wrong: string;
  right: string;
  note: string;
}

export type RuleStatus = 'active' | 'disabled' | 'superseded';

export interface RuleRecord {
  id: string;
  time: string;
  cat: string;
  text: string;
  status?: RuleStatus;
  supersededBy?: string;
}

export interface PendingRuleSuggestion {
  id: string;
  time: string;
  cat: string;
  text: string;
  source?: string;
  conflictWithId?: string;
}

export interface RuleConflict {
  id: string;
  time: string;
  existingRuleId: string;
  existingRuleText: string;
  candidateId: string;
  candidateText: string;
  cat: string;
  reason: string;
  resolved: boolean;
  resolution?: 'keep_existing' | 'replace_with_new' | 'keep_both';
}

export interface MemoryStore {
  corrections: CorrectionRecord[];
  rules: RuleRecord[];
  pendingSuggestions?: PendingRuleSuggestion[];
  conflicts?: RuleConflict[];
}

export interface HistoryRecord {
  id: string;
  timestamp: string;
  operationType: string;
  letterType?: string;
  sourceText: string;
  resultText: string;
  summaryText?: string;
  detectedCategory?: string;
  mode: ProcessingMode;
}

export interface UsageExampleSummary {
  id: string;
  cat: string;
  type: string;
  sim: number;
  catMatch: boolean;
  source: string;
}

export interface UsageLogItem {
  id: string;
  time: string;
  request: string;
  mode: RequestMode;
  detectedCategory: string;
  memoryUsed: boolean;
  examples: UsageExampleSummary[];
}

export interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface TurnContext {
  request: string;
  reply: string;
  effCat: string | null;
}

export interface ThreadMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  originalText?: string;
  correctedText?: string;
  summaryText?: string;
  isGeneralQuestion?: boolean;
  mode: RequestMode;
  timestamp: string;
  usedIds?: string[];
  effCat?: string | null;
  memoryUsed?: boolean;
  dateSummary?: string;
  dateFlag?: 'ambiguous' | 'conflict' | 'invalid' | null;
  turn?: TurnContext;
  savedCorrection?: boolean;
}

export interface StaffEntry {
  lineIndex: number;
  name: string;
  employeeId: string;
  status: string;
  needsReview: boolean;
  raw: string;
}

export interface StaffAuditEntry {
  id: number;
  action: 'import' | 'create' | 'update' | 'delete' | 'replace';
  summary: string;
  actorId: string;
  actorName: string;
  before?: unknown;
  after?: unknown;
  createdAt: string;
}

export interface ParsedLetter {
  summary: string;
  body: string;
  changes: string;
  alerts: string;
  isStructured: boolean;
}

export interface PublicUser {
  id: string;
  username: string;
  role: 'owner' | 'standard';
  permissions?: string[];
  disabled?: boolean;
  createdAt: string;
}

export interface AuthStatus {
  lockEnabled: boolean;
  hasOwner: boolean;
  ownerSetupAvailable?: boolean;
  authenticated: boolean;
  user: {
    id: string;
    username: string;
    role: 'owner' | 'standard';
    permissions?: string[];
  } | null;
  allowedSyncEmails: string[];
  limits: {
    minUsernameLen: number;
    minOwnerPinLen: number;
    minOwnerInitialPasswordLen: number;
    minStandardPasswordLen: number;
  };
}

export const BOOK_TEMPLATE_DEFAULT_CATEGORIES = [
  'شؤون المنتسبين',
  'المواقف والحضور',
  'الشؤون المالية',
  'الإيفادات والمهمات الرسمية',
  'المشتريات والتجهيز',
  'النشاط القرآني',
  'المخاطبات الإدارية',
  'القوالب المرنة',
] as const;

export type TemplateFieldType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'date'
  | 'select'
  | 'multiselect'
  | 'staff_single'
  | 'staff_multiple'
  | 'currency'
  | 'line_items'
  | 'attachments';

export interface TemplateFieldValidation {
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  pattern?: string;
  patternMessage?: string;
}

export interface TemplateVisibilityCondition {
  dependsOnKey: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'not_empty';
  value?: string;
}

export interface TemplateField {
  id: string;
  key: string;
  label: string;
  type: TemplateFieldType;
  order: number;
  required: boolean;
  defaultValue?: string;
  placeholder?: string;
  helpText?: string;
  options?: string[];
  validation?: TemplateFieldValidation;
  visibilityCondition?: TemplateVisibilityCondition;
}

export interface DynamicBookTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  bodyTemplate: string;
  fields: TemplateField[];
  isActive: boolean;
  isFavorite: boolean;
  favoritedBy?: string[];
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
  createdBy?: string;
  ownerId?: string;
  visibility?: 'private' | 'shared';
  sharedWith?: string[];
}

export interface CurrencyFieldValue {
  amount: string;
  words: string;
  currencyUnit?: string;
}

export interface LineItemFieldRow {
  description: string;
  quantity: string;
  amount: string;
}

export interface AttachmentFieldItem {
  name: string;
  size: number;
  type: string;
}

export interface StaffSelectionValue {
  lineIndex?: number;
  name: string;
  employeeId: string;
}

export type TemplateFieldValue =
  | string
  | StaffSelectionValue
  | Array<string | StaffSelectionValue>
  | CurrencyFieldValue
  | LineItemFieldRow[]
  | AttachmentFieldItem[];

export interface GeneratedLetterRecord {
  id: string;
  templateId: string;
  templateName: string;
  category: string;
  createdAt: string;
  letterNumber?: string;
  staffNames: string[];
  finalText: string;
  values: Record<string, TemplateFieldValue>;
  createdBy?: string;
  ownerId?: string;
  visibility?: 'private' | 'shared';
  sharedWith?: string[];
}

export const DISPATCH_DELEGATE_ROLES = [
  'السائق',
  'المصور',
  'القارئ',
  'السيد',
  'الشيخ الدكتور',
] as const;

export type DispatchDelegateRole = (typeof DISPATCH_DELEGATE_ROLES)[number];

export interface DispatchDelegateItem {
  id: string;
  role: DispatchDelegateRole;
  staff: StaffSelectionValue | '';
}

export interface VehicleRecord {
  id: string;
  plateNumber: string;
  vehicleType: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  ownerId?: string;
  visibility?: 'private' | 'shared';
  sharedWith?: string[];
}

