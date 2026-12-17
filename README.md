# MarkFlow

**Offline, browser-based examination marks entry, verification, calculation, and export.**

MarkFlow is built for teachers and examination staff who need to enter, verify, calculate, and export examination scores quickly without sending student data to external servers.

**Live Application:** [https://ssajarif.github.io/MarkFlow/](https://ssajarif.github.io/MarkFlow/)

> **[Screenshot Placeholder — `docs/images/markflow-overview.png`]**
> *Capture: MarkFlow Fast Entry workspace on desktop (`1280×800`) showing the TopBar (`MarkFlow · Saved`, navigation tabs, and action toolbar), column selection checkboxes, active row inputs, and calculated total.*

---

## Core Features (Implemented)

- **100% Offline Client-Side Execution:** Runs completely inside your browser. Zero external API calls, cloud databases, analytics, or user accounts.
- **Local Password Protection & AES-256-GCM Vault:** Protects unfinished workspaces in `localStorage` using PBKDF2-SHA256 (`600,000` iterations) key derivation and dual-slot atomic writes, with manual lock (`Ctrl+Shift+L`), configurable inactivity auto-lock, and final erasure.
- **Flexible Sheet Setup & Presets:** Quick presets (`ID + Score`, `ID + Q1–Q4`, `Last-Digits ID`), custom or auto-numbered row headers, column reordering, and up to four column modes:
  - **Standard** (free text or validated marks)
  - **Sequential** (auto-prefilled serial IDs with prefix, start, step, and zero padding)
  - **Last Digits (`suffix`)** (auto-prepends a fixed ID prefix while shifting entered trailing digits)
  - **Calculated** (`Sum`, `Best N`, or `Weighted Sum` with optional decimal rounding and keyword numeric mapping)
- **Fast Entry Monitor (Desktop & Mobile):** High-contrast single-row entry workspace with per-column inclusion checkboxes, range/whole-number validation, allowed keyword buttons (such as `Absent`, `Cancelled`, `Expelled`), row jump (`Ctrl+G`), Undo/Redo history, and a compact, minimizable mobile numeric keypad (`<= 50dvh`) with `ABC` / `123` native keyboard switching.
- **Echo Check Sequence (Visual Timed Verification):** Displays entered values one cell at a time at a configurable display duration (`0.3s–4.0s`) and pause gap (`0.0s–3.0s`), with per-column selection checkboxes, `Prev invalid` / `Next invalid` jumps, duplicate ID warnings, and inline editing (`E`). *(Visual replay only — no text-to-speech or audio playback is implemented.)*
- **Full Sheet View & Live Diagnostics:** Filterable multi-row table, multi-sheet switcher, inline editing, **Edit/Insert Calculated Column** modal, and verification counts for duplicate IDs, invalid marks, missing required values, and calculation errors.
- **Spreadsheet Import & Export:** Imports `.csv`, `.tsv`, `.txt`, `.xlsx`, and `.xls`; exports UTF-8 BOM `.csv` (with CSV formula-injection neutralization), `.xlsx` (single sheet or multi-sheet `Download All Sheets`), `.xls`, and full workspace `.marks-backup.json` backups.
- **Accessible Light & Dark Themes:** Warm cream light mode, dark mode, and system-following theme (`Ctrl+L`) using locally bundled Plus Jakarta Sans and JetBrains Mono fonts.

---

## Quick Start

### Use Online or Offline in Your Browser
1. Open [https://ssajarif.github.io/MarkFlow/](https://ssajarif.github.io/MarkFlow/) in a modern desktop or mobile browser over HTTPS.
2. On the welcome screen, click **Create a new sheet**, **Import a spreadsheet**, or **Restore workspace backup**.
3. Choose a workspace password (minimum 5 characters) to encrypt local recovery data.
4. Configure columns in **Setup**, enter marks in **Fast Entry**, verify in **Echo Check** and **Full Sheet**, then click **Export & Finish** to download your final files and optionally erase local browser storage.

### Run Locally from Source
```bash
npm install
npm run dev
```
Open `http://localhost:3000` in your browser. For full development and deployment instructions, see the [Development Guide](./docs/DEVELOPMENT.md).

---

## Privacy & Security Overview

- Examination sheets and marks stay in your browser (`localStorage`) and are **never uploaded** to any server.
- While unlocked, active workspace data resides in browser memory; every saved copy written to `localStorage` is encrypted with AES-256-GCM.
- **Important caveats:**
  - Exported spreadsheets (`.csv`, `.xlsx`, `.xls`) and downloaded workspace backups (`.marks-backup.json`) are saved as **unencrypted files** on your device.
  - Because passwords are never stored anywhere, forgotten passwords **cannot be recovered**.
  - On shared office computers, always click **Export & Finish** → confirm erasure when done, or click **Lock** (`Ctrl+Shift+L`) when stepping away.

Read the complete details in [Data Privacy & Security](./docs/DATA_PRIVACY.md).

---

## Browser Compatibility

MarkFlow requires a modern browser supporting:
- **Web Crypto API** (`crypto.subtle` and `crypto.getRandomValues` — requires a secure context: `https://` or `http://localhost`)
- **Web Storage** (`localStorage`)
- **File & Blob APIs** (used for spreadsheet import, export downloads, and JSON backups)
- Standard CSS Grid, Flexbox, and dynamic viewport units (`dvh`)

Tested in `jsdom` via Vitest (`npm test`); formal cross-browser manual matrices (Chrome, Firefox, Safari, Edge, Android/iOS browsers) are not automated in this repository.

---

## Documentation

### For Teachers & Examination Staff
- [User Guide](./docs/USER_GUIDE.md) — Step-by-step walkthrough from setup and Fast Entry to Echo Check, calculations, and export.
- [Import & Export Guide](./docs/IMPORT_EXPORT.md) — Supported formats, limits, leading-zero preservation, formulas, and troubleshooting.
- [Keyboard Shortcuts & Mobile Controls](./docs/KEYBOARD_SHORTCUTS.md) — All keyboard shortcuts and mobile keypad modes.
- [Data Privacy & Security](./docs/DATA_PRIVACY.md) — Encryption design, shared-computer safety, backup caveats, and final cleanup.
- [Frequently Asked Questions (FAQ)](./docs/FAQ.md) — Answers to common workflow, privacy, and recovery questions.

### For Developers & Maintainers
- [Development & Deployment Guide](./docs/DEVELOPMENT.md) — Prerequisites, scripts, Vite config, environment notes, and GitHub Pages CI.
- [Architecture Overview](./docs/ARCHITECTURE.md) — Component map, central state flow, calculation graph, verification, and crypto/vault lifecycle.
- [Testing Guide](./docs/TESTING.md) — Vitest test suites, test breakdown, running tests, and known test coverage gaps.
- [Changelog](./docs/CHANGELOG.md) — Summary of current documented capabilities (`[Unreleased]`).
- [Reliability & Data-Safety Plan](./docs/RELIABILITY_PLAN.md) — Existing internal engineering design notes.

---

## Technology Stack

- **UI:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Typography:** Locally bundled `@fontsource/plus-jakarta-sans` and `@fontsource/jetbrains-mono`
- **Spreadsheets:** SheetJS (`xlsx` v0.20.3 from CDN tarball)
- **Build & Test:** Vite 8, Vitest 5, Testing Library, jsdom
- **Hosting:** Static build deployed to GitHub Pages via GitHub Actions

---

## License

MarkFlow is licensed under the **GNU General Public License v3.0 only (GPL-3.0-only)**. You may use, study, modify, and redistribute the software under the terms of that license. If you distribute a modified version, the GPL-3.0 requirements apply, including providing the corresponding source code and preserving required notices.

See the full text in [`LICENSE`](./LICENSE). The copyright notice is **Copyright (C) 2026 MarkFlow contributors**.

Third-party dependencies and assets remain subject to their own licenses; see their respective project notices.
