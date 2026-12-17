# Architecture Overview

MarkFlow is a client-only React + TypeScript Single-Page Application (SPA). All parsing, verification, calculation, cryptography, and file export logic runs in-browser with no backend server.

---

## 1. Component & Module Map

```text
src/main.tsx
 └── ErrorBoundary (neutral crash screen + safe workspace discard option)
      └── App.tsx (central state, vault lifecycle, autosave, undo/redo, global shortcuts)
           ├── TopBar.tsx (3 containers: Identity/SaveStatus, Navigation tabs, Action Toolbar)
           ├── WelcomeView.tsx (first-run workflow guide & modal help guide)
           ├── RecoveryScreen.tsx (locked unlock prompt, legacy migration prompt, corrupted fallback)
           ├── SetupView.tsx (presets, columns, modes, validation, calculations, row headers)
           ├── FastEntryMonitor.tsx (single-row monitor, ColumnSelectionPanel, mobile keypad + gear menu)
           ├── EchoCheckMonitor.tsx (timed visual sequence replay, ColumnSelectionPanel, inline edit)
           ├── SheetGridView.tsx (filterable table, multi-sheet switcher, verification summary, calc modal)
           └── Modals:
                ├── ImportModal.tsx (CSV/TSV/TXT/XLSX/XLS preview, header selection, warnings)
                ├── RestoreBackupModal.tsx (plaintext JSON backup preview & overwrite confirmation)
                ├── PasswordModal.tsx (create password, legacy migrate, change password, inactivity lock)
                ├── DoneModal.tsx (pre-export checks, batch export, verified storage erasure)
                └── ShortcutsModal.tsx (keyboard shortcut reference)
```

Shared pure modules in `src/utils/`:
- **`crypto.ts`** — Web Crypto PBKDF2-SHA256 derivation, AES-256-GCM encryption/decryption, canonical AAD checks, password strength helper.
- **`storage.ts`** — Dual-slot `localStorage` persistence (`a`/`b` + pointer), boot inspection, payload sanitization, legacy plaintext detection/cleanup, workspace erasure verification.
- **`vaultLifecycle.ts`** — Atomic password rotation across both vault slots and safe legacy plaintext-to-encrypted migration.
- **`seqAndSuffix.ts`** — Sequential value generation, Last-Digits (`suffix`) shifting & prefix formatting, cell validation, preset planning, Fast Entry & Echo Check column selection overrides.
- **`calculations.ts`** — Topological ordering, cycle detection, `sum` / `best_of` / `weighted_sum` evaluation, keyword numeric mapping, precision formatting.
- **`verification.ts`** — Row activity detection, duplicate ID detection, invalid/blank-required/calc-error indexing across single sheets and full workspaces.
- **`history.ts`** — Per-sheet Undo/Redo stack (`maxSteps = 100`, `1200 ms` coalescing for consecutive edits to the same cell).
- **`importData.ts`** — Safe file limits/signatures, CSV/TSV/TXT & SheetJS `.xlsx`/`.xls` parsing, margin trimming, formula cached-value & precision diagnostics.
- **`exportData.ts`** — CSV BOM + formula-injection escaping, SheetJS `.xlsx`/`.xls` export with string preservation for leading-zero / `12+` digit IDs, multi-sheet `.xlsx` export.
- **`workspaceBackup.ts`** — Export/parse/validation for `.marks-backup.json` portable workspace backups (25 MB cap).

---

## 2. Central State & Persistence Flow (`App.tsx`)

### Startup Inspection (`inspectStoredWorkspace`)
On mount, `App.tsx` inspects `localStorage` and enters one of five `VaultStatus` states:
1. `'none'` — No encrypted vault or legacy data; displays `WelcomeView` (or `RecoveryScreen` if welcome dismissed).
2. `'locked'` — Valid encrypted vault found in slot A or B; shows neutral `RecoveryScreen` unlock prompt without decrypting or leaking metadata.
3. `'legacy_migration'` — Old unencrypted keys (`scriptentry_sessions_v1`, etc.) contain user data with no vault yet; prompts user to encrypt or discard. *(Empty untouched legacy defaults are cleaned silently.)*
4. `'corrupted'` — Both slots fail structural validation; blocks silent overwrite and lets the user restore a `.marks-backup.json` backup or explicitly discard damaged keys.
5. `'unlocked'` — Active key material (`VaultKeyMaterial` in a ref) and decrypted `sessions` live in React state.

### Dual-Slot Autosave & History Loop
Every mutation in **Setup**, **Fast Entry**, **Echo Check**, or **Full Sheet** passes through `updateActiveSession`:
1. Optional Undo/Redo snapshot recorded via `history.ts` (`coalesceCell` merges typing in the same cell within `1200 ms`; config/row additions record distinct undo steps).
2. Calculated columns recompute synchronously (`recalculateSheetRows`).
3. `session.revision` increments (used by `DoneModal` to detect whether an export is still current for that sheet).
4. `App.tsx` schedules a **`300 ms`** debounced save chain: serializes `DecryptedWorkspacePayload`, encrypts with a fresh 12-byte random IV via `AES-256-GCM`, writes the inactive `localStorage` slot (`a` or `b`), verifies read-back, then flips `marks_entry_vault_ptr_v1`.

---

## 3. Core Functional Engines

### Calculation Engine (`calculations.ts`)
- Builds a directed dependency graph across `mode === 'calculated'` columns and computes topological order (`computeCalculationOrder`) with cycle guards (`wouldCreateCalculationCycle`).
- Evaluates `sum`, `best_of` (descending sort, top `bestCount`), and `weighted_sum` (per-source `weights[colId] ?? 1`).
- Ignores blank cells (returns `''` if all sources on a row are blank).
- Resolves source values via `parseNumericOrMappedKeyword`: accepts finite numbers directly, or maps non-numeric keywords through the source column's `validation.keywordValues` (case-insensitive trimmed lookup). Unmapped non-numeric values or upstream error states emit structured `CalculationCellError` entries without throwing.

### Verification Engine (`verification.ts`)
- Computes `activeRowCount` per sheet up to the last row containing non-sequential user data.
- Flags:
  - **Invalid cells:** Fails `validateCellValue(col, raw)` (range bounds, integer-only, allowed keywords).
  - **Calculation errors:** Present in `recalculateSheetRows(...).errors`.
  - **Duplicate IDs:** On columns where `isIdentifierColumn(col)` is true (explicitly checked, or auto-inferred from header names matching `id`, `roll`, `reg`, `script`, `code`, `matric` unless disabled). Keys are normalized via `.trim().toLowerCase()` so outer spaces are ignored while **leading zeros (`"0042"` vs `"42"`) stay distinct**.
  - **Missing required values:** Blank cells in `col.required` columns within `activeRowCount`.

### Per-Column Selection (`ColumnSelectionPanel.tsx` & `seqAndSuffix.ts`)
Fast Entry and Echo Check share the reusable `ColumnSelectionPanel` UI component and parallel selection helpers:
- **Fast Entry** excludes read-only `calculated` columns (`includeCalculated = false`) and includes `standard`, `suffix`, and `sequential` columns (with `sequential` defaulting unchecked).
- **Echo Check** includes all column modes including `calculated` (`includeCalculated = true`) so users can verify computed totals as well (`sequential` defaults unchecked; `standard`, `suffix`, and `calculated` default checked).
- Each view maintains independent selection overrides (`col.id -> boolean`) in `App.tsx` state (reset when switching workspaces/locking) and automatically prunes removed or ineligible column IDs.

---

## 4. Theme & Responsive CSS Architecture (`src/index.css` & `index.html`)

- Semantic CSS variables (`--bg-page`, `--bg-surface`, `--bg-surface-alt`, `--bg-surface-rowhdr`, `--bg-subtle`, `--bg-input`, `--text-primary`, `--text-secondary`, `--text-muted`, `--border-subtle`, `--border-strong`, `--border-rowhdr`) are defined in `src/index.css` for light (warm low-glare cream) and `.dark` (deep slate) modes.
- An inline bootstrap `<script>` in `index.html` reads `localStorage.getItem('scriptentry_theme')` before React mounts to set `.dark` synchronously and eliminate theme flash on load.
- Mobile Fast Entry uses CSS classes `.fast-entry-numpad-area` (`max-height: 50dvh`) and `.fast-entry-numpad-key` (`clamp(40px, 5.8dvh, 46px)`, shrinking to `30px–36px` under `max-height: 500px`) for responsive landscape/portrait usability.

---

## 5. Compatibility Identifiers & Design Notes

- **Updated Branding vs. Retained Compatibility Keys:** User-facing metadata (`metadata.json`), npm package naming (`package.json` `"markflow"`), and exported workspace backups (`app: "MarkFlow"`, `markflow-workspace-*.marks-backup.json`) use **MarkFlow** branding, while internal storage keys (`marks_entry_vault_a_v1`, `marks_entry_vault_b_v1`, `marks_entry_vault_ptr_v1`, `scriptentry_sessions_v1`, `scriptentry_active_id_v1`, `scriptentry_echo_v1`, `scriptentry_theme`) and the backup format ID (`"marks-entry-workspace-backup"`) are intentionally preserved so existing encrypted workspaces, legacy migrations, saved themes, and prior backup files remain compatible.
- **Build & Dev Environment:** `vite.config.ts` has no external API keys or `loadEnv()` usage; only `process.env.DISABLE_HMR` is checked for Google AI Studio dev mode.
- **Echo Check Visual-Only Design:** Echo Check does not implement Web Speech synthesis, audio files, or column-specific abbreviations.
