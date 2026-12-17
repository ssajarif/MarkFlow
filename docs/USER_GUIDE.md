# MarkFlow User Guide

This guide walks teachers and examination staff through the MarkFlow workflow—from starting a local encrypted workspace and optionally importing a roster to entering marks on desktop or mobile, reviewing and calculating marks in Full Sheet, running final sequential verification with Echo Check, and exporting finished files safely.

> **Offline Privacy Note:** MarkFlow runs inside your web browser with no server uploads or user accounts. Every automatic save to browser storage is encrypted locally with the password you choose.

---

## Table of Contents

1. [Getting Started](#1-getting-started)
2. [Setting Up an Examination (`Setup`)](#2-setting-up-an-examination-setup)
3. [Importing an Existing Marksheet (Optional)](#3-importing-an-existing-marksheet-optional)
4. [Entering Marks (`Fast Entry` — Desktop)](#4-entering-marks-fast-entry--desktop)
5. [Entering Marks on Mobile](#5-entering-marks-on-mobile)
6. [Reviewing and Calculating Marks in Full Sheet (`Full Sheet`)](#6-reviewing-and-calculating-marks-in-full-sheet-full-sheet)
7. [Final Sequential Verification with Echo Check (`Echo Check`)](#7-final-sequential-verification-with-echo-check-echo-check)
8. [Exporting and Finishing (`Export & Finish`)](#8-exporting-and-finishing-export--finish)
9. [Top Bar, Passwords, Locking & JSON Backups](#9-top-bar-passwords-locking--json-backups)
10. [Using MarkFlow Safely on a Shared Computer](#10-using-markflow-safely-on-a-shared-computer)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. Getting Started

When you open MarkFlow without a saved workspace in the browser, you see the **Welcome to MarkFlow** screen introducing the 5-step workflow and your local storage options.

![MarkFlow welcome screen showing the 5-step workflow and starting actions](./images/welcome.png)

- **What you are looking at:** The initial welcome card summarizing the five stages (`Set Up or Import` → `Fast Entry` → `Full Sheet Review` → `Echo Check & Verification` → `Export & Finish`) alongside the local encryption notice and top-bar **Getting started** / **Theme** (`System` / `Light` / `Dark`) controls.
- **Important controls:**
  - **Create a new sheet** starts a fresh batch and prompts you to set a workspace password (minimum **5 characters**) and an inactivity auto-lock timer (default: **5 minutes**).
  - **Import a spreadsheet** previews a `.csv`, `.tsv`, `.txt`, `.xlsx`, or `.xls` file before prompting you to set a workspace password.
  - **Restore workspace backup** restores a previously downloaded `.marks-backup.json` file.
  - **Skip introduction** hides the welcome overview for future visits (you can reopen it anytime from **Getting started** in the top bar).
- **What to do next:** Click **Create a new sheet** (or **Import a spreadsheet** if you already have a roster) and choose a workspace password. If you return later to an unfinished session in the same browser, MarkFlow shows the **Protected Workspace** lock screen until you enter your password.

---

## 2. Setting Up an Examination (`Setup`)

After unlocking or starting a sheet, **Setup** lets you name the examination batch and define each column's entry rules, validation bounds, and row headers.

![MarkFlow Sheet Setup screen showing batch name, presets, and column rules](./images/setup.png)

- **What you are looking at:** The **Sheet Setup** view displaying the three top-bar containers above the setup form: quick presets, **Exam / Batch Name**, **Number of Columns**, and the **Column Headers & Entry Rules** cards.
- **Important controls:**
  - **Presets (`ID + Score`, `ID + Q1–Q4`, `Last-Digits ID`) & `Import CSV / Excel`:** Apply common marksheet layouts in one click (with confirmation if replacing populated columns) or import an existing spreadsheet. The matching preset button stays highlighted whenever your current column configuration matches that exact preset, and clears automatically if you customize columns or settings away from it.
  - **Input Mode (`Standard`, `Sequential`, `Last Digits`, `Calculated`):**
    - **Standard:** Manual entry for marks or text, with optional `Min Value`, `Max Value`, `Whole numbers`, `Block Enter if invalid`, **Allowed Text Keywords** (e.g., `Abs` or `Absent`), keypad shortcut toggles, and **Numeric value for calculations** (e.g., mapping `Abs → 0`).
    - **Sequential:** Auto-fills serial IDs using `Prefix`, `Start Number`, `Step`, and `Min Digits (Pad)`.
    - **Last Digits:** Keeps a `Fixed Prefix` (such as `2401`) so you only type the trailing digits during Fast Entry.
    - **Calculated:** Computes live `Sum`, `Best N`, or `Weighted Sum` values from selected source columns.
  - **Identifier & Required flags:** Check **Student ID / Identifier column** to enable duplicate ID checks, and **Required** to flag missing cells on populated rows.
  - **Row Headers & Entry Preferences** *(below the column cards)*: Configure initial row count (`1–2000`), `Auto Numbered` (`SL No. 1, 2...`) vs `Custom Row Headers List`, and whether row headers are included in exports.
- **What to do next:** Confirm your column headers and rules, then click **Start Fast Entry** (or **Apply & Resume Entry**) to begin recording marks—or click **Import CSV / Excel** beside the presets if you want to load an existing roster or marksheet first.

---

## 3. Importing an Existing Marksheet (Optional)

If you already have a student list or partial mark sheet, use **Import CSV / Excel** (from Welcome, **Setup**, or **Full Sheet**) to load `.csv`, `.tsv`, `.txt`, `.xlsx`, or `.xls` files (up to `10 MB` and `32` imported columns) offline in your browser. If you are building a new marksheet from scratch, skip ahead to [Entering Marks (`Fast Entry` — Desktop)](#4-entering-marks-fast-entry--desktop).

![MarkFlow Import CSV / TSV / Excel modal showing file summary, header row selector, and data preview](./images/import.png)

- **What you are looking at:** The **Import CSV / TSV / Excel File** dialog previewing `cs201_midterm_roster.csv`, displaying the detected worksheet, column/row counts, **Header row** selector (`Row 1 (first row) · Suggested`), destination toggle (`New sheet` vs `Replace current`), and the 5-row data preview table.
- **Important controls:**
  - **Worksheet selector** *(for multi-sheet Excel workbooks)* and **Change file** to pick a different workbook or sheet.
  - **Header row selector:** Confirm the auto-detected header row or override (`No header row` or `Row 1–10`).
  - **New sheet / Replace current:** Defaults to `New sheet` when your active sheet already contains entries; choosing `Replace current` requires an explicit overwrite confirmation checkbox.
  - **Headers Only (0 Entries) / Import N Entries:** Imports only the column structure or imports headers plus all data rows.
- **What to do next:** Click **Import N Entries** (or **Headers Only**). MarkFlow opens the imported sheet in **Setup** so you can verify column modes, validation bounds, and ID flags before entering or reviewing marks. See the [Import & Export Guide](./IMPORT_EXPORT.md) for formula-cache, leading-zero, and delimiter details.

---

## 4. Entering Marks (`Fast Entry` — Desktop)

**Fast Entry** displays one row at a time in large tabular-monospace cards so you can read physical mark sheets and type rapidly without losing your place.

![MarkFlow Fast Entry on desktop showing Entry columns checkboxes, active row cards, and calculated Total](./images/fast-entry-desktop.png)

- **What you are looking at:** The active student row (`SL No. 5`), showing the **Entry columns** selection box at the top, editable entry cards for `Student ID` (Last Digits prefix `2401` + `005`), `Part A`, `Part B`, and the highlighted active `Lab` cell, a read-only `Total` (`Calc · Sum`) card, and row/cell navigation buttons along the bottom.
- **Important controls:**
  - **Entry columns checkboxes:** Check or uncheck columns to control which fields receive cursor focus (`Enter` / `Tab`). Unchecked columns (including `Sequential` columns by default) stay visible as read-only context and are skipped automatically; `Calculated` columns are always skipped.
  - **Keyboard flow:** Press **`Enter`** or **`Tab`** to advance to the next selected cell (pressing `Enter` on the last row automatically adds a new row). Use **`Shift + Enter`** / **`Shift + Tab`** or **`Backspace`** on an empty cell to move back, **`↑` / `↓`** to switch rows in the same column, **`Ctrl + G`** (`Cmd + G` on Mac) / **Go to Row...** to jump to a specific row, and **Latest** to jump to the final row.
- **What to do next:** Enter scores row by row. When you finish entering marks, switch to **Full Sheet** in the top navigation bar to review the complete grid, run or inspect calculations, and make any corrections.

---

## 5. Entering Marks on Mobile

On screens narrower than `768px`, **Fast Entry** keeps the single-row entry cards at the top and anchors a compact onscreen numeric keypad at the bottom (`<= 50dvh`) so tapping numbers never triggers jarring mobile soft-keyboard jumps.

![MarkFlow Fast Entry on mobile showing row cards, Abs keyword button, and compact numeric keypad](./images/fast-entry-mobile.png)

- **What you are looking at:** The mobile **Fast Entry** screen (`390×844`) displaying `SL No. 5`, `Entry columns` selection chips above the row cards, the active `Lab` cell (`26`), the `Abs` allowed-keyword button, row navigation buttons, and the compact 4-column numeric keypad.
- **Important controls:**
  - **Row toolbar (`↑ Prev`, `↓ Next`, `↓ Latest`, `+ Row`):** Move between rows or append a new row with one thumb tap.
  - **Keyword row (`Abs`):** Displays 1-tap buttons for keywords enabled in **Setup** for keypad entry. Buttons are disabled if the active cell's column does not allow that keyword.
  - **Numeric keypad (`0–9`, `.`, `Backspace`, `Clear`, `Enter`):** Enters digits cleanly into the focused cell; the 2-row **Enter** button advances to the next selected cell.
  - **Gear icon (`⚙`) menu (bottom-left):** Switch between **Custom Numpad**, device **`ABC`** keyboard, device **`123`** keyboard, or **Minimize keypad** (collapses to a **Show Keypad** pill—helpful on short landscape screens).
- **What to do next:** Tap **Enter** after each score to step through students, then tap **Full Sheet** in the top navigation bar when ready to inspect the entire sheet.

---

## 6. Reviewing and Calculating Marks in Full Sheet (`Full Sheet`)

**Full Sheet** provides a spreadsheet-style table of every row, live verification diagnostics, calculated columns, and multi-sheet workspace controls so you can review, edit, calculate, and correct the full marksheet before final sequential verification.

![MarkFlow Full Sheet view showing Verification Summary, filter box, Edit/Insert Calculated Column button, and marks table](./images/full-sheet.png)

- **What you are looking at:** The **Full Sheet** view for `CS201 Midterm Examination`, showing the sheet selector and workspace actions (`New Sheet`, `Import CSV / Excel`, `Backup Workspace`, `Restore Backup`), the **Verification Summary** banner (`1 incomplete row`), the **Filter rows or IDs...** box, the **Edit/Insert Calculated Column** button, and the complete marks grid including the read-only `Total` (`Calc`) column.
- **Important controls:**
  - **Verification Summary & issue jumpers:** Continuously flags `Invalid values`, `Calc errors`, `Duplicate IDs` (trimmed, case-insensitive, preserving leading zeros), `Missing required values`, and `Incomplete rows`, with buttons like **Next Incomplete Row (1)** and **Per-column completion** to locate them immediately.
  - **Calculated columns (`Edit/Insert Calculated Column`):** Supports **Sum**, **Best N**, and **Weighted Sum** across non-calculated or upstream calculated columns (circular dependencies are blocked). Blank source cells are ignored unless all sources are blank; unmapped text keywords raise a clear calculation error until mapped numerically in **Setup**.
  - **Inline editing & navigation:** Edit any non-calculated cell directly in the grid (Undo/Redo applies cleanly), click any row number (`1`, `2`, `3`...) to jump back to that row in **Fast Entry**, or click **+ Append Row**.
  - **Multi-sheet switcher:** Switch between sheets in the same encrypted workspace or create/delete sheets.
- **What to do next:** Resolve any flagged diagnostics and verify your calculated totals, then switch to **Echo Check** for a final sequential check of entered values.

---

## 7. Final Sequential Verification with Echo Check (`Echo Check`)

**Echo Check** steps through selected values one cell at a time at a steady visual rhythm so you can perform a final sequential check against physical scripts without scanning a dense spreadsheet grid.

> **Visual Verification Only:** Echo Check is strictly visual—it does **not** use text-to-speech or audio playback.

![MarkFlow Echo Check Sequence showing column selection, timing sliders, highlighted cell card, and playback controls](./images/echo-check.png)

- **What you are looking at:** The **Echo Check Sequence** screen showing the **Echo Check columns** checkboxes (`5 of 5 selected`), **Display Duration (Speed)** and **Pause Between Items** sliders, **Jump to Row**, the large highlighted value card (`Part A: 26`, `#2 / 25`), the row context strip underneath, and the playback footer.
- **Important controls:**
  - **Echo Check columns:** Choose which columns participate in playback (`Standard`, `Last Digits`, and `Calculated` columns start checked; `Sequential` columns start unchecked). Unchecked columns are skipped during playback and duplicate-ID notices.
  - **Timing sliders:** Set **Display Duration** (`0.3s–4.0s`) and **Pause Between Items** (`0.0s–3.0s`—displays a brief `—` gap so repeated identical scores are easy to distinguish).
  - **Playback & quick correction:** Click **Start Echo Check** (or press **`Space`**) to play/pause, **`←` / `→`** (**Prev** / **Next**) or **Restart** to step manually, **Jump to Row** to start from any row, **Prev invalid / Next invalid** (when issues exist) to inspect flagged cells, or press **`E`** / click **Fix Value (E)** to edit a cell inline without leaving Echo Check.
- **What to do next:** Once sequential verification is complete, click **Export & Finish** in the top bar (or **CSV** / **XLSX** / **XLS** directly) to review export status and download your final marksheet.

---

## 8. Exporting and Finishing (`Export & Finish`)

When your session is ready, click **Export & Finish** in the top bar to verify all sheets, download final files, and optionally erase local browser storage.

![MarkFlow Export & Finish modal showing pre-export verification, completed XLSX export status, and Step 2 cleanup confirmation](./images/export-finish.png)

- **What you are looking at:** The **Export Examination Sheets** dialog after completing an `.xlsx` download (`Exported (up to date)`), showing the **Pre-export verification** summary at the top, **Step 1** single-sheet (`CSV` / `XLSX`) and combined (**Download All Sheets (.xlsx)**) export buttons, and **Step 2** local cleanup confirmation.
- **Important controls:**
  - **Pre-export verification:** Shows workspace status (`All clear`, `incomplete row`, or `items need attention`), with **Jump to First Issue** and **View verification details** when warnings exist.
  - **Step 1 · Export Examination Sheets:** Download **All Sheets (.xlsx)** or per-sheet **CSV** / **XLSX**. MarkFlow tracks each sheet's revision (`Exported (up to date)`, `Modified since last export`, or `Not yet exported`).
  - **Step 2 · Optional Local Cleanup:** Once all sheets are exported at their latest revision, check **I confirm that my exported files have been saved** to enable **Erase Local Workspace** (or use **Erase without exporting...** if you intentionally want to discard without saving).
- **What to do next:** Verify that your downloaded `.xlsx` or `.csv` files open cleanly in Excel/LibreOffice. If you are working on a shared computer, confirm Step 2 and click **Erase Local Workspace** before closing the browser.

---

## 9. Top Bar, Passwords, Locking & JSON Backups

Once unlocked, the top bar organizes MarkFlow into three containers:
- **Brand & Save Status (`MarkFlow · Saved`):** Shows `Saving...`, `Saved`, or `Save failed`. Clicking **MarkFlow** returns to **Fast Entry**.
- **Mode Navigation:** Four equal tabs — **Setup**, **Fast Entry**, **Full Sheet**, and **Echo Check**.
- **Workspace Toolbar:** **Undo / Redo** (`Ctrl+Z` / `Ctrl+Shift+Z` or `Ctrl+Y`), **Shortcuts** (`?`), **Password & Auto-Lock Settings** (shield icon), **Lock** (`Ctrl+Shift+L`), **Getting started**, **Theme** (`System` / `Light` / `Dark`, `Ctrl+L`), **CSV** (`Ctrl+D`) + export/backup menu, and **Export & Finish**.

### Passwords, Locking & Portable Backups
- **Lock Immediately:** Click **Lock** or press **`Ctrl+Shift+L`** (`Cmd+Shift+L`). Pending encrypted saves flush first, in-memory sheets and key material clear, and MarkFlow returns to the lock screen.
- **Auto-Lock Timer & Password Change:** Click the shield icon in the top bar to adjust the inactivity timeout (`2`, `5`, `10`, `15 minutes`, or `Off`) or change your password. Passwords require at least **5 characters** and **cannot be recovered if forgotten**.
- **Full Workspace Backup (`.marks-backup.json`):** Use **CSV dropdown → Backup Workspace** (or **Backup Workspace** in **Full Sheet**) to export all sheets, settings, and row headers into one portable JSON file.
  - **Security Warning:** `.marks-backup.json` files are **unencrypted plaintext JSON** so they can be restored across devices or if a password is forgotten. Keep them private.

---

## 10. Using MarkFlow Safely on a Shared Computer

1. Always set a strong, unique workspace password when creating or importing a workspace.
2. Keep the **5-minute** (or **2-minute**) Auto-Lock enabled if you might step away from the desk.
3. Press **`Ctrl+Shift+L`** (or click **Lock**) before walking away temporarily.
4. When finished, use **Export & Finish** → verify your downloaded spreadsheets → check confirmation → **Erase Local Workspace** so no encrypted recovery copies remain in browser storage.
5. Move or delete downloaded `.csv`, `.xlsx`, `.xls`, and `.marks-backup.json` files from the shared computer's `Downloads` folder when you leave.

---

## 11. Troubleshooting

- **Forgot workspace password:** Passwords cannot be reset. Unless you saved a `.marks-backup.json` backup or exported `.csv`/`.xlsx` files earlier, click **Discard previous workspace** on the lock screen to clear browser storage and start over.
- **"Saved Workspace Unreadable" (`corrupted`) error:** Browser storage was damaged outside MarkFlow. Restore from a `.marks-backup.json` file or click **Discard Damaged Data & Start Fresh**.
- **Save failed / storage quota warning:** Browser storage for the site may be full or blocked. Immediately use **Download Full Backup (.json)** or **Export Active CSV** from the error banner so no entered marks are lost.
- **Excel strips leading zeros or expands long roll numbers:** Re-export as **`.xlsx`** (MarkFlow writes `0`-prefixed and `12+` digit IDs as Excel text cells) or import the UTF-8 `.csv` via Excel's **Data → From Text/CSV** (`65001: Unicode (UTF-8)`) wizard.
- **Mobile keypad covers the screen in landscape:** Open the bottom-left **⚙ Gear** menu on the keypad and choose **Minimize keypad** (tap **Show Keypad** anytime to bring it back).
- **Web Crypto error on an HTTP URL:** Browser encryption requires `https://` or `http://localhost`. Use [https://ssajarif.github.io/MarkFlow/](https://ssajarif.github.io/MarkFlow/) or `localhost`.
