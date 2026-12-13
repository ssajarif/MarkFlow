export type ColumnMode = 'standard' | 'sequential' | 'suffix';

export interface ColumnValidation {
  enabled: boolean;
  min: string; // empty string means no min bound
  max: string; // empty string means no max bound
  integerOnly: boolean;
  blockInvalidAdvance: boolean;
  allowedKeywords?: string[];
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

export type ThemeMode = 'light' | 'dark';

export interface EchoSettings {
  displayMs: number;
  pauseMs: number;
  includeSequential: boolean;
}

export interface SheetSession {
  config: SheetConfig;
  rows: string[][];
  rowHeaders: string[];
  activeRow: number;
  activeCol: number;
  updatedAt: number;
  setupCompleted: boolean;
}
