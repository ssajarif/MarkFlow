# Testing Guide

MarkFlow uses **Vitest v5.1.2**, **React Testing Library (`@testing-library/react`)**, **`@testing-library/jest-dom`**, and **`jsdom`** for automated unit and component integration testing.

---

## 1. Running Tests & Type Checks

| Command | Purpose |
| :--- | :--- |
| **`npm test`** | Run the full test suite once (`vitest run`) |
| **`npm run test:watch`** | Run Vitest in interactive file-watch mode (`vitest`) |
| **`npm run lint`** | Run TypeScript type-checking (`tsc --noEmit`) |

Every push to `main` automatically runs `npm test`, `npm run lint`, and `npm run build` in GitHub Actions before deploying to GitHub Pages.

---

## 2. Current Test Suite Inventory

**Total:** **20 test files** containing **117 tests** (`src/utils/__tests__/` and `src/components/__tests__/`).

### Utility Tests (`src/utils/__tests__/`) — 10 Files, 72 Tests

| File | Tests | Scope Covered |
| :--- | :---: | :--- |
| `calculations.test.ts` | 7 | `sum`, `best_of`, `weighted_sum`, blank ignoring, keyword mapping & unmapped errors, topological order, cycle prevention |
| `crypto.test.ts` | 5 | PBKDF2-SHA256 non-extractable key derivation, unique random IV per write, AES-256-GCM roundtrip, wrong-password/tampered-AAD rejection, password strength scoring |
| `exportData.test.ts` | 6 | CSV/XLSX matrix generation, BOM/CRLF formatting, leading-zero & 12+ digit string preservation, negative numbers vs formula-injection sanitization |
| `history.test.ts` | 5 | Undo/redo stack ordering, `maxSteps = 100` capping, `1200 ms` same-cell coalescing, multi-sheet isolation |
| `importData.test.ts` | 11 | `trimEmptyEdges`, header detection, UTF-8/BOM CSV/TSV/XLSX parsing, formula cached values & errors, scientific notation expansion, 16+ digit warning, margin preservation |
| `seqAndSuffix.test.ts` | 12 | Sequential defaults & padding, Last-Digits shifting, keyword preservation in suffix mode, validation range/integer checks, preset planning, active preset detection, Fast Entry/Echo Check selection helpers |
| `storage.test.ts` | 10 | Dual-slot `localStorage` atomic commit, pointer fallback on slot corruption, quota failure handling, payload sanitization, legacy plaintext detection & verified erasure |
| `vaultLifecycle.test.ts` | 4 | Password rotation across both slots (and stale backup cleanup on failure), safe legacy plaintext migration & verification |
| `verification.test.ts` | 6 | Duplicate ID normalization (leading zeros kept, outer whitespace ignored), missing required values, invalid cells, calculation errors, workspace summary |
| `workspaceBackup.test.ts` | 6 | Backup payload serialization, `MarkFlow` branding/filename with legacy `'Marks Entry'` restore compatibility, JSON/format validation, rejection of malformed backup files, workspace summary counts |

### Component & Integration Tests (`src/components/__tests__/`) — 10 Files, 45 Tests

| File | Tests | Scope Covered |
| :--- | :---: | :--- |
| `App.lifecycle.test.tsx` | 6 | First-run welcome flow, password creation/unlock, lock & inactivity lock clearing, corrupted recovery, backup restore |
| `CalculatedAndUndoFlow.test.tsx` | 3 | Calculated column setup, Full Sheet **Edit/Insert Calculated Column** modal, live recalculation with Undo/Redo |
| `DoneModal.test.tsx` | 3 | Multi-sheet export tracking (`Exported` vs `Not yet exported`), pre-export warning confirmation, verified local data erasure |
| `EchoCheckSelection.test.tsx` | 4 | Echo Check per-column selection checkboxes, skipping unchecked columns, empty selection guard, live cell sync |
| `ImportModal.test.tsx` | 2 | Multi-sheet selection, header override, warning banners, confirm-replace protection |
| `Prompt09Features.test.tsx` | 6 | Verification checks, custom keyword keypad pinning, Full Sheet issue navigation, Echo Check pause/edit |
| `Prompt11Usability.test.tsx` | 9 | Mobile/desktop TopBar 3-container responsive layout, navigation tab order (`Setup → Fast Entry → Full Sheet → Echo Check`), pre-unlock alignment, compact mobile Fast Entry keypad, `ABC`/`123`/`Minimize keypad` gear menu, `row-span-2` Enter |
| `SetupView.test.tsx` | 7 | Preset switching confirmation, derived active preset button feedback, targeted column deletion & mode change confirmation, validation & row header settings |
| `UndoRedoFlow.test.tsx` | 1 | End-to-end cell entry Undo/Redo integration across views |
| `VerificationFlow.test.tsx` | 4 | Verification summary counts, jump-to-issue controls, guarded export prompts |

---

## 3. Verified Coverage vs. Known Gaps

While core data logic, cryptography, persistence, and React DOM behavior have strong unit/component test coverage under `jsdom`, the following areas are **not** verified by automated tests in this repository:

- **No Real-Browser End-to-End (E2E) Suite:** No Playwright or Cypress suite tests MarkFlow inside Chromium, Firefox, or WebKit.
- **Mobile Viewport & Touch Geometry:** CSS rules such as `max-height: 50dvh`, `env(safe-area-inset-bottom)`, soft-keyboard viewport resizing, and real touch interactions on Android/iOS cannot be measured visually by `jsdom`.
- **Real File Download / Picker Behavior:** File downloads (`Blob` + `<a download>`) and OS file pickers are mocked/inspected in unit tests rather than exercised through a real browser download manager.
- **Large Scale Performance:** Importing near-limit sheets (e.g., `50,000` rows or `500,000` cells) or testing multi-megabyte `localStorage` quota exhaustion varies by browser engine and is not benchmarked automatically in CI.
