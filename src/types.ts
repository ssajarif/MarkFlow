export type ColumnMode = 'standard' | 'sequential' | 'suffix' | 'calculated';

export type CalculationOperation = 'sum' | 'best_of' | 'weighted_sum';

export interface ColumnCalculation {
  operation: CalculationOperation;
  sourceColIds: string[];
  bestCount?: number; // used when operation === 'best_of'
  weights?: Record<string, number>; // used when operation === 'weighted_sum'
  decimalPlaces?: number | null; // null/undefined = auto clean decimals
}

export interface ColumnValidation {
  enabled: boolean;
  min: string; // empty string means no min bound
  max: string; // empty string means no max bound
  integerOnly: boolean;
  blockInvalidAdvance: boolean;
  allowedKeywords?: string[];
  keywordValues?: Record<string, number>; // lowercase trimmed keyword -> numeric value for calculations
  keypadKeywords?: string[]; // subset of allowedKeywords pinned to Fast Entry onscreen keypad
}

export interface ColumnConfig {
  id: string;
  header: string;
  mode: ColumnMode;
  // Sequential prefill settings
  seqPrefix: string;
  seqStart: number;
  seqStep: number;
  seqPadLength: number;
  // Suffix / last-digits settings
  suffixPrefix: string;
  suffixDigits: number;
  suffixZeroPad: boolean;
  autoAdvanceOnDigits: boolean;
  // Optional input validation
  validation?: ColumnValidation;
  // Optional calculated column configuration
  calculation?: ColumnCalculation;
  // Optional examination verification roles
  isIdentifier?: boolean;
  required?: boolean;
}

export interface SheetConfig {
  id: string;
  name: string;
  columns: ColumnConfig[];
  initialRowCount: number;
  rowHeaderMode: 'auto' | 'custom';
  rowHeaderPrefix: string;
  customRowHeaders: string[];
  includeRowHeaderInExport: boolean;
  skipSequentialInEntry: boolean;
}

export type AppMode = 'setup' | 'entry' | 'echo' | 'grid';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface EchoSettings {
  displayMs: number;
  pauseMs: number;
  includeSequential: boolean;
}

export interface WorkspaceSecuritySettings {
  inactivityTimeoutMs: number; // 0 disables auto-lock; default is 5 minutes (300_000 ms)
}

export interface SheetSession {
  config: SheetConfig;
  rows: string[][];
  rowHeaders: string[];
  activeRow: number;
  activeCol: number;
  updatedAt: number;
  setupCompleted: boolean;
  revision: number;
}

export type VaultStatus = 'none' | 'locked' | 'unlocked' | 'corrupted' | 'legacy_migration';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface StorageCleanupResult {
  ok: boolean;
  remainingKeys: string[];
  error?: string;
}

export interface EncryptedWorkspaceEnvelope {
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  cipher: 'AES-256-GCM';
  iv: string;
  aad: string;
  ct: string;
  updatedAt: number;
}

export interface DecryptedWorkspacePayload {
  v: 1;
  sessions: SheetSession[];
  activeId: string;
  echoSettings: EchoSettings;
  securitySettings: WorkspaceSecuritySettings;
}

export interface VaultInspectionResult {
  status: Exclude<VaultStatus, 'unlocked'>;
  envelope: EncryptedWorkspaceEnvelope | null;
  corruptedReason?: string;
}
