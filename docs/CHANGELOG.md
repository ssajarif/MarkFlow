# Changelog

All notable features and fixes documented here reflect the current inspected codebase.

> **Repository History Note:** This workspace does not include `.git` commit history or version tags (and `package.json` version remains `"0.0.0"`), so no historical release dates or version numbers are inferred.

---

## [Unreleased]

### Added / Implemented
- **Getting Started & Workspace Welcome (`WelcomeView`, `RecoveryScreen`):**
  - 5-step workflow introduction, first-run dismissal (`markflow_welcome_dismissed_v1`), and quick actions to create, import, or restore a workspace.
- **Local Encryption & Vault Persistence (`crypto.ts`, `storage.ts`, `vaultLifecycle.ts`, `PasswordModal`):**
  - `AES-256-GCM` encryption with `PBKDF2-SHA256` (`600,000` iterations, 16-byte random salt, 12-byte random IV per save, canonical AAD validation, non-extractable `CryptoKey`).
  - Dual-slot atomic `localStorage` commits (`a` / `b` + pointer), fallback recovery on slot corruption, legacy plaintext migration prompt, manual lock (`Ctrl+Shift+L`), configurable inactivity auto-lock (`2`–`15` min or `Off`), and password rotation.
- **Marksheet Setup (`SetupView`):**
  - Three quick presets (`ID + Score`, `ID + Q1–Q4`, `Last-Digits ID`) with data-preservation confirmation dialogs.
  - Four column modes: `Standard`, `Sequential`, `Last Digits (suffix)`, and `Calculated`.
  - Input validation (`min`, `max`, `integerOnly`, `blockInvalidAdvance`), comma-separated Allowed Keywords with keypad pinning and calculation numeric value mapping (`keywordValues`), Identifier & Required column flags, and auto/custom row headers.
- **Calculation Engine (`calculations.ts`, `SheetGridView`):**
  - Live `Sum`, `Best N`, and `Weighted Sum` calculated columns with topological dependency evaluation, cycle prevention, blank-skipping, decimal precision controls, and in-grid **Edit/Insert Calculated Column** modal.
- **Fast Entry & Mobile Keypad (`FastEntryMonitor`, `ColumnSelectionPanel`):**
  - Giant single-row entry view with per-column inclusion checkboxes, keyboard-first navigation, Undo/Redo (`100`-step stack with `1200 ms` cell coalescing), and `Ctrl+G` row jump.
  - Mobile-only compact 4-column numeric keypad (`<= 50dvh`), vertical `Enter` key, bottom-left Gear (`⚙`) menu (`ABC`, `123`, `Custom Numpad`, `Minimize keypad`), row navigation toolbar (`Prev`, `Next`, `Latest`, `+ Row`), and optional keyword shortcut buttons.
- **Echo Check Visual Verification (`EchoCheckMonitor`, `ColumnSelectionPanel`):**
  - Sequential visual cell playback with Display Duration (`0.3s–4.0s`) and Pause Between Items (`0.0s–3.0s`) sliders, per-column selection checkboxes, `Prev invalid` / `Next invalid` jumps, row jump, duplicate ID alerts, and inline editing (`E`). *(Visual verification only — no audio/TTS.)*
- **Full Sheet, Verification & Export (`SheetGridView`, `Verification`, `ImportModal`, `DoneModal`, `workspaceBackup.ts`):**
  - Multi-sheet switcher, row search filter, live verification summary (duplicates preserving leading zeros, invalid values, missing required fields, calculation errors, incomplete rows).
  - Offline import (`.csv`, `.tsv`, `.txt`, `.xlsx`, `.xls` up to 10 MB / 32 imported columns), CSV BOM + formula-injection neutralization, `.xlsx`/`.xls` export preserving `0`-prefixed and `12+` digit IDs as text, combined `Download All Sheets (.xlsx)`, plaintext `.marks-backup.json` backup/restore, and verified local storage erasure in **Export & Finish**.
- **UI, Theme & CI/CD (`TopBar`, `index.css`, `.github/workflows/deploy.yml`):**
  - Responsive 3-container TopBar across desktop and mobile with mode navigation ordered `Setup → Fast Entry → Full Sheet → Echo Check`, Light/Dark/System themes with locally bundled fonts, GitHub Actions CI running `npm test`, `npm run lint`, and `npm run build` for GitHub Pages deployment, and 20 Vitest test suites (117 tests).
- **Branding & Repository Consistency (`metadata.json`, `package.json`, `workspaceBackup.ts`):**
  - Updated `metadata.json` (`MarkFlow`) and `package.json`/`package-lock.json` package name (`markflow`), updated workspace backup `app` metadata (`"MarkFlow"`) and download filename prefix (`markflow-workspace-*.marks-backup.json`) while keeping `WORKSPACE_BACKUP_FORMAT` (`"marks-entry-workspace-backup"`), legacy `'Marks Entry'` backup restore support, and all 7 `localStorage` keys compatible, and removed unused `.env.example` template placeholders.
- **Navigation Order, Workflow Docs & Preset Active State (`TopBar`, `SetupView`, `WelcomeView`, `docs/USER_GUIDE.md`):**
  - Ordered main navigation tabs as `Setup → Fast Entry → Full Sheet → Echo Check`, updated Welcome and User Guide workflow order so **Full Sheet** review/calculations precede **Echo Check** verification, and added derived active-state highlighting (`aria-pressed`) on matching Setup preset buttons.
