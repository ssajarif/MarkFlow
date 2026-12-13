# Marks Entry — Revised Reliability, Privacy & Data-Safety Plan

**Scope**: Stabilize the existing local-first Marks Entry application, protect confidential student marks at rest on shared office computers via **Encrypted Local Recovery (Option A)**, eliminate data-loss and security hazards across the lifecycle, clean up unused template dependencies, and add automated regression tests using Vitest. No cloud services, accounts, analytics, telemetry, or standalone Echo Check redesign are included in this cycle.

---

## 1. Architectural Decisions

### A. Encrypted Local Recovery (Web Crypto API)
- **Cipher**: `AES-256-GCM` with authenticated metadata (`AAD`).
- **Key Derivation**: `PBKDF2` with `SHA-256`, `600,000` iterations, 128-bit (`16`-byte) random `salt`, deriving a **non-extractable** 256-bit `CryptoKey` (`extractable = false`, usages `['encrypt', 'decrypt']`).
- **IV / Nonce Policy**: Fresh cryptographically random 96-bit (`12`-byte) IV generated via `crypto.getRandomValues` on every encryption write.
- **Envelope Format (`v: 1`)**:
  ```json
  {
    "v": 1,
    "kdf": "PBKDF2-SHA256",
    "iterations": 600000,
    "salt": "<base64>",
    "cipher": "AES-256-GCM",
    "iv": "<base64>",
    "aad": "1|PBKDF2-SHA256|600000|AES-256-GCM|<salt>",
    "ct": "<base64>",
    "updatedAt": 1700000000000
  }
  ```
  - Envelope structure, version (`v === 1`), KDF/cipher identifiers, iteration floor (`>= 100,000`), salt/IV byte lengths, and AAD match are validated before calling `crypto.subtle.decrypt`.
- **Password Rules**:
  - Minimum length `5` characters; no upper bound or character-class restrictions.
  - Advisory strength indicator (`Weak`, `Fair`, `Strong`) that warns without blocking.
  - Confirmation input required when creating or changing passwords.
  - Zero persistence of passwords, plaintext secrets, or encryption keys (`localStorage`, `sessionStorage`, `IndexedDB` never store keys/passwords).
  - Explicit user notice that forgotten passwords cannot be recovered (no reset/backdoor).

### B. Zero-Plaintext Storage & Safe Two-Slot Atomic Commits
- All sheets, marks, student IDs, column configs, active cursor, and echo settings are stored exclusively inside the encrypted payload (`marks_entry_vault_a_v1` / `marks_entry_vault_b_v1` + 1-byte pointer `marks_entry_vault_ptr_v1`).
- Only non-sensitive UI theme preference (`scriptentry_theme`) remains unencrypted for flicker-free dark mode in `index.html`.
- **Two-slot write strategy**: Each encrypted autosave writes to the inactive slot (`a` or `b`) first; only after `localStorage.setItem` succeeds does the pointer flip to that slot. Failed/quota writes leave the previous valid recovery copy untouched and surface a visible save-error notice.
- **Legacy migration**: If pre-encryption `scriptentry_sessions_v1` exists with user data and no encrypted vault exists yet, prompt the user on startup to encrypt & migrate it with a new password (then delete the plaintext keys) or discard it. Untouched empty legacy defaults are removed immediately so no plaintext marks linger.

### C. Startup, Lock & Inactivity Workflow
- **No workspace (`none`)**: Clean welcome/home screen; clicking **New Workspace** or **Import CSV / Excel** prompts the user to create a workspace password (plus inactivity timeout choice, default 5 minutes).
- **Existing encrypted workspace (`locked`)**: Neutral recovery screen displaying `"An unfinished workspace was found on this computer. Enter your password to continue."` with zero leakage of sheet names, counts, or marks. Includes Unlock, generic error on wrong password (without clearing vault), and explicitly confirmed **Discard previous workspace**.
- **Corrupted vault (`corrupted`)**: Never overwrites with a blank workspace; offers explicit confirmed discard only.
- **Autosave & Lock**:
  - Short-debounce (`300ms`) serialized encrypted autosave queue after edits, with `Saving...` / `Saved` / `Save failed` indicator in `TopBar`.
  - Manual **Lock** button (`TopBar`), keyboard shortcut (`Ctrl+Shift+L`), and configurable inactivity timer (default `5 minutes`).
  - Locking flushes any pending encrypted save, clears in-memory decrypted sessions and key references, and returns immediately to the neutral recovery screen.
  - Does **not** rely on `beforeunload`/`unload` for encryption, saving, or cleanup.

### D. Redesigned Done / Finalization Flow
- Preserves confidential erasure of all local workspace data on completion.
- Lists all sheets in `DoneModal` with export status (`Exported` vs `Not yet exported`), provides one-click **Download All CSVs** and per-sheet CSV/XLSX downloads, and defaults to exporting unexported sheets before wiping both vault slots, pointer, legacy keys, and in-memory state.

---

## 2. Critical Fixes vs. Enhancements

### Critical Data-Loss & Security Fixes
1. **Encrypted Recovery & Safe Persistence (`src/utils/crypto.ts`, `src/utils/storage.ts`, `src/components/RecoveryScreen.tsx`, `src/components/PasswordModal.tsx`, `src/App.tsx`)**: Protect confidential marks on shared computers; prevent `localStorage` corruption from crashing boot; surface quota/write errors visibly; safe two-slot writes.
2. **Setup Draft & Column Removal Safety (`src/components/SetupView.tsx`, `src/utils/seqAndSuffix.ts`)**: Targeted per-column delete button with confirmation if column has data; confirmation when reducing column count would drop non-empty columns; flush setup edits on view exit.
3. **Last-Digits (`suffix`) Keyword & Rapid-Typing Fixes (`src/utils/seqAndSuffix.ts`, `src/components/FastEntryMonitor.tsx`)**: Prevent `slice(-maxDigits)` and `suffixPrefix` from corrupting allowed keywords like `Absent`; replace `requestAnimationFrame`-only cursor advancement race with synchronous ref tracking (`suffixRawRef`) so rapid typing does not bleed into the previous cell.
4. **Import/Export Security & Integrity (`src/utils/exportData.ts`, `src/utils/importData.ts`, `src/components/ImportModal.tsx`)**: Neutralize CSV/Excel formula injection (`=`, `+`, `@`, `\t`, `\r`, and non-numeric `-`) while keeping negative numeric scores untouched; warn in `ImportModal` when `> 32` columns are truncated; set `setupCompleted: missingHeaderCount === 0` so incomplete imports reopen in `Setup`.
5. **Echo Check Consistency & Cursor Clamping (`src/components/EchoCheckMonitor.tsx`)**: Clamp `currentIdx` when `items.length` shrinks and align `populatedRowCount` with `items` filtering.
6. **Crash Safety (`src/components/ErrorBoundary.tsx`, `src/main.tsx`)**: Neutral error boundary with reload & safe reset options without exposing encrypted data.

### Enhancements & Tooling Cleanup
1. **Multi-sheet Done Export Safeguard (`src/components/DoneModal.tsx`, `src/App.tsx`)**: Track exported sheets in memory and prevent accidental silent loss of secondary sheets.
2. **Vitest Setup (`package.json`, `vitest.config.ts` / `vite.config.ts`)**: Add `vitest` dev-only dependency with `"test": "vitest run"`.
3. **Unused Template Dependency Cleanup (`package.json`)**: Remove verified unused packages (`@google/genai`, `express`, `dotenv`, `motion`, `tsx`, `@types/express`) and replace `__dirname` with `import.meta.dirname` in `vite.config.ts`.

---

## 3. Compatibility Risks for Existing Saved Data

| Risk | Mitigation |
| :--- | :--- |
| Pre-encryption `scriptentry_sessions_v1` in browser | Detect legacy key on startup; auto-clean if untouched default, or prompt user to encrypt with a new password and delete plaintext keys. |
| Older `ColumnValidation` lacking `allowedKeywords` | Sanitize missing optional fields (`allowedKeywords: []`) during `sanitizeSession`. |
| Row length / cursor drift in older saved sheets | Normalize row widths to `columns.length` and clamp `activeRow`/`activeCol` on decrypt/load. |
| Negative numbers vs formula-injection escaping | Only prefix `'` when cell starts with `=`, `+`, `@`, `\t`, `\r`, or `-` when NOT matching `/^-?\d+(\.\d+)?$/`. |

---

## 4. Verification & Test Plan

- `src/utils/__tests__/crypto.test.ts`: PBKDF2 key derivation, non-extractable key check, unique IV per write, encrypt/decrypt roundtrip, wrong-password rejection, tampered AAD/ciphertext/version rejection, password strength assessment, PBKDF2 timing benchmark.
- `src/utils/__tests__/storage.test.ts`: Two-slot atomic write & pointer fallback on slot corruption, quota failure preservation of prior slot, full `localStorage` sanitization/recovery, legacy plaintext detection & cleanup, `clearWorkspaceStorage`.
- `src/utils/__tests__/seqAndSuffix.test.ts`: Sequential defaults (`2106`/`1`/`3`), suffix LSB shifting, `allowedKeywords` preservation in suffix mode, validation range + keywords, `applyConfigToSession` column preservation/removal.
- `src/utils/__tests__/importData.test.ts`: `trimEmptyEdges`, `detectHasHeaderRow`, CSV/XLSX import parsing, `#` entries counting without header, `missingHeaderCount` & `>32` column warnings.
- `src/utils/__tests__/exportData.test.ts`: CSV/Excel matrix building, leading-zero & 12+ digit preservation, negative number preservation vs formula-injection escaping.
- Post-implementation gates: `npm test`, `npm run lint`, and `npm run build` must all pass cleanly.

---

## 5. Implementation & Benchmark Notes

- **PBKDF2 Iteration Count (`600,000`)**: Measured on Node 22 Web Crypto API at **~479 ms** for a single derivation (`createVaultKeyMaterial` / `unlock`). Because the non-extractable `CryptoKey` stays in memory while unlocked and every 300 ms autosave generates only a fresh 96-bit IV + `AES-256-GCM` encryption, unlocking takes ~0.5 s while typing and autosaving incur negligible latency. Keeping the full `600,000` iteration count is recommended and verified.
- **Bundle & Tooling**: Removed unused `@google/genai`, `express`, `dotenv`, `motion`, `tsx`, and `@types/express`; lazy-loaded `xlsx` in `importData.ts` / `exportData.ts`; added Vitest (`vitest run`).
- **Verification**: All 5 Vitest suites (21 tests), `npm run lint` (`tsc --noEmit`), and `npm run build` (`vite build`) pass cleanly.

