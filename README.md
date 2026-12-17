# MarkFlow

**Offline, browser-based examination marks entry, verification, calculation, and export.**

MarkFlow is built for teachers and examination staff who need to enter, verify, calculate, and export examination scores quickly without sending student data to external servers.

**Live Application:** [https://ssajarif.github.io/MarkFlow/](https://ssajarif.github.io/MarkFlow/) · **[Read the User Guide](./docs/USER_GUIDE.md)**

---

## Application Overview

MarkFlow guides you from sheet configuration or spreadsheet import through high-speed entry, visual verification, and spreadsheet export—all inside your browser with local AES-256-GCM encryption.

![MarkFlow Welcome screen showing the 5-step workflow and local encryption options](docs/images/welcome.png)
*The MarkFlow welcome screen introduces the 5-step examination workflow and lets you create a new sheet, import an existing spreadsheet, or restore a workspace backup.*

---

## Core Features (Implemented)

### Fast Marks Entry (Desktop & Mobile)

- **Desktop Fast Entry Monitor:** Displays one student record at a time in high-contrast tabular typography so your eyes stay on the script in front of you. Includes per-column selection checkboxes, range and whole-number validation, allowed keyword shortcuts (e.g., `Abs`, `Absent`, `Cancelled`), row jump (`Ctrl+G`), Undo/Redo history, and automatic calculated column previews.

![MarkFlow Fast Entry on desktop](docs/images/fast-entry-desktop.png)
*Desktop Fast Entry (`1440×900`): per-column inclusion checkboxes, Last-Digits student ID prefixing (`2401` + `005`), live validated mark cells, read-only `Total` calculation, and keyboard navigation controls.*

- **Responsive Mobile Entry:** On phones (`< 768px`), Fast Entry switches to a sticky compact 4-column numeric keypad (`<= 50dvh`) with row navigation (`Prev`, `Next`, `Latest`, `+ Row`), optional 1-tap keyword buttons, a 2-row `Enter` key, and a gear (`⚙`) menu to switch to your device's `ABC` / `123` keyboards or minimize the keypad.

![MarkFlow Fast Entry on mobile with compact numeric keypad](docs/images/fast-entry-mobile.png)
*Mobile Fast Entry (`390×844`): active row cards paired with the sticky compact numeric keypad, keyword button (`Abs`), and quick row navigation.*

### Full Sheet Review, Verification & Calculated Columns

- **Full Sheet Grid & Live Diagnostics:** View and edit all rows in a filterable spreadsheet table, switch between multiple sheets in the same encrypted workspace, insert or edit live **Calculated** columns (`Sum`, `Best N`, or `Weighted Sum` with optional decimal precision and keyword numeric mapping), and review live counts for duplicate IDs, invalid marks, missing required fields, calculation errors, and incomplete rows.

![MarkFlow Full Sheet review with calculated Total column and Verification Summary](docs/images/full-sheet.png)
*Full Sheet review showing the Verification Summary banner, row filter, multi-sheet switcher, `Edit/Insert Calculated Column` button, and calculated `Total` column.*

### Security, Setup, Verification & Export

- **100% Offline Client-Side Execution:** Runs completely inside your browser. Zero external API calls, cloud databases, analytics, or user accounts.
- **Local Password Protection & AES-256-GCM Vault:** Protects unfinished workspaces in `localStorage` using PBKDF2-SHA256 (`600,000` iterations) key derivation and dual-slot atomic writes, with manual lock (`Ctrl+Shift+L`), configurable inactivity auto-lock, and verified local erasure on finish.
- **Flexible Sheet Setup & Presets:** Quick presets (`ID + Score`, `ID + Q1–Q4`, `Last-Digits ID`), custom or auto-numbered row headers, column reordering, and four column modes (**Standard**, **Sequential**, **Last Digits**, and **Calculated**).
- **Echo Check Sequence (Visual Timed Verification):** Performs final sequential verification by stepping through entered values one cell at a time at a configurable display duration (`0.3s–4.0s`) and pause gap (`0.0s–3.0s`), with per-column selection checkboxes, `Prev invalid` / `Next invalid` jumps, duplicate ID warnings, and inline editing (`E`). *(Visual replay only — no text-to-speech or audio playback is implemented.)*
- **Spreadsheet Import & Export:** Imports `.csv`, `.tsv`, `.txt`, `.xlsx`, and `.xls`; exports UTF-8 BOM `.csv` (with CSV formula-injection neutralization), `.xlsx` (single sheet or multi-sheet `Download All Sheets`), `.xls`, and full workspace `.marks-backup.json` backups.
- **Accessible Light & Dark Themes:** Warm cream light mode, dark mode, and system-following theme (`Ctrl+L`) using locally bundled Plus Jakarta Sans and JetBrains Mono fonts.

---

## Quick Start

For a complete visual walkthrough of every screen, see the **[MarkFlow User Guide](./docs/USER_GUIDE.md)**.

### Use Online or Offline in Your Browser
1. Open [https://ssajarif.github.io/MarkFlow/](https://ssajarif.github.io/MarkFlow/) in a modern desktop or mobile browser over HTTPS.
2. On the welcome screen, click **Create a new sheet**, **Import a spreadsheet**, or **Restore workspace backup**.
3. Choose a workspace password (minimum 5 characters) to encrypt local recovery data.
4. Configure columns in **Setup** (or import an existing file), enter marks in **Fast Entry**, review, edit, and calculate in **Full Sheet**, perform final sequential verification in **Echo Check**, then click **Export & Finish** to download your final files and optionally erase local browser storage.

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
- [User Guide](./docs/USER_GUIDE.md) — Step-by-step walkthrough from setup and optional import through Fast Entry, Full Sheet, Echo Check, and export.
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
