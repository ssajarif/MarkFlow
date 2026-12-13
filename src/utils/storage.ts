import { EchoSettings, SheetSession, ThemeMode } from '../types';
import { createInitialSession } from './seqAndSuffix';

const SESSIONS_KEY = 'scriptentry_sessions_v1';
const ACTIVE_ID_KEY = 'scriptentry_active_id_v1';
const THEME_KEY = 'scriptentry_theme';
const ECHO_KEY = 'scriptentry_echo_v1';

export const DEFAULT_ECHO_SETTINGS: EchoSettings = {
  displayMs: 1200,
  pauseMs: 400,
  includeSequential: false,
};

export function loadAllSessions(): SheetSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) {
      const initial = createInitialSession();
      saveAllSessions([initial]);
      return [initial];
    }
    const parsed = JSON.parse(raw) as SheetSession[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const initial = createInitialSession();
      saveAllSessions([initial]);
      return [initial];
    }
    if (
      parsed.length === 1 &&
      !parsed[0].setupCompleted &&
      parsed[0].config.rowHeaderPrefix === 'Script'
    ) {
      const hasAnyData = parsed[0].rows.some((row) =>
        row.some((val, cIdx) => parsed[0].config.columns[cIdx]?.mode !== 'sequential' && val.trim() !== '')
      );
      if (!hasAnyData) {
        const initial = createInitialSession();
        saveAllSessions([initial]);
        return [initial];
      }
    }
    return parsed;
  } catch {
    return [createInitialSession()];
  }
}

export function saveAllSessions(sessions: SheetSession[]): void {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadActiveSessionId(sessions: SheetSession[]): string {
  try {
    const saved = localStorage.getItem(ACTIVE_ID_KEY);
    if (saved && sessions.some((s) => s.config.id === saved)) {
      return saved;
    }
  } catch {
    // ignore
  }
  return sessions[0].config.id;
}

export function saveActiveSessionId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_ID_KEY, id);
  } catch {
    // ignore
  }
}

export function clearStoredSessions(): void {
  try {
    localStorage.removeItem(SESSIONS_KEY);
    localStorage.removeItem(ACTIVE_ID_KEY);
  } catch {
    // ignore
  }
}

export function loadTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // ignore
  }
  return 'light';
}

export function saveTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch {
    // ignore
  }
}

export function loadEchoSettings(): EchoSettings {
  try {
    const raw = localStorage.getItem(ECHO_KEY);
    if (!raw) return DEFAULT_ECHO_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<EchoSettings>;
    return {
      displayMs:
        typeof parsed.displayMs === 'number' && Number.isFinite(parsed.displayMs)
          ? parsed.displayMs
          : DEFAULT_ECHO_SETTINGS.displayMs,
      pauseMs:
        typeof parsed.pauseMs === 'number' && Number.isFinite(parsed.pauseMs)
          ? parsed.pauseMs
          : DEFAULT_ECHO_SETTINGS.pauseMs,
      includeSequential:
        typeof parsed.includeSequential === 'boolean'
          ? parsed.includeSequential
          : DEFAULT_ECHO_SETTINGS.includeSequential,
    };
  } catch {
    return DEFAULT_ECHO_SETTINGS;
  }
}

export function saveEchoSettings(settings: EchoSettings): void {
  try {
    localStorage.setItem(ECHO_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}
