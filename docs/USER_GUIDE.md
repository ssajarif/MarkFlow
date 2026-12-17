# MarkFlow User Guide

This guide walks teachers and examination staff through the full MarkFlow workflow—from opening a workspace and entering marks to double-checking scores, exporting files, and clearing confidential data on shared computers.

> **Offline Design Note:** MarkFlow runs inside your web browser with no server uploads or accounts. Every automatic local save is encrypted with a password you choose.

---

## Table of Contents

1. [Getting Started & Starting a Workspace](#1-getting-started--starting-a-workspace)
2. [Understanding the Top Bar & Navigation](#2-understanding-the-top-bar--navigation)
3. [Setting Up a Marksheet (`Setup`)](#3-setting-up-a-marksheet-setup)
4. [Importing Existing Spreadsheets](#4-importing-existing-spreadsheets)
5. [Fast Data Entry (`Fast Entry`)](#5-fast-data-entry-fast-entry)
6. [Calculated Columns (`Sum`, `Best N`, `Weighted Sum`)](#6-calculated-columns-sum-best-n-weighted-sum)
7. [Full Sheet Review & Multi-Sheet Management (`Full Sheet`)](#7-full-sheet-review--multi-sheet-management-full-sheet)
8. [Echo Check Visual Verification (`Echo Check`)](#8-echo-check-visual-verification-echo-check)
9. [Verification Checks & Warnings](#9-verification-checks--warnings)
10. [Exporting & Finishing (`Export & Finish`)](#10-exporting--finishing-export--finish)
11. [Workspace Passwords, Locking & JSON Backups](#11-workspace-passwords-locking--json-backups)
12. [Using MarkFlow Safely on a Shared Computer](#12-using-markflow-safely-on-a-shared-computer)
13. [Troubleshooting](#13-troubleshooting)

---

## 1. Getting Started & Starting a Workspace

When you first visit MarkFlow with no saved workspace in the browser, you see the **Welcome to MarkFlow** screen outlining the 5-step workflow:

1. **Set Up or Import**
2. **Fast Entry**
3. **Full Sheet Review**
4. **Echo Check & Verification**
5. **Export & Finish**

> **[Screenshot Placeholder — `docs/images/welcome-screen.png`]**
> *Capture: Initial MarkFlow Welcome / Recovery screen showing "Create a new sheet", "Import a spreadsheet", and "Restore workspace backup".*

From here you can choose:
- **Create a new sheet** (or **New Workspace** if you dismissed the welcome guide): Prompts you to set a workspace password (minimum **5 characters**) and choose an inactivity auto-lock timer (default: **5 minutes**).
- **Import a spreadsheet** (or **Import CSV / Excel**): Lets you preview a `.csv`, `.tsv`, `.xlsx`, or `.xls` file first, then set a password to open it in **Setup**.
- **Restore workspace backup**: Restores a previously downloaded `.marks-backup.json` file after setting a new local encryption password.

If a previously encrypted workspace is already saved in the browser, MarkFlow shows the **Protected Workspace** screen asking for your password before revealing any sheet names or scores.

---

## 2. Understanding the Top Bar & Navigation

Once unlocked, the top bar organizes MarkFlow into three visually separated boxes:

- **Brand & Save Status Box (`MarkFlow · Saved`):** Displays `Saving...`, `Saved`, or `Save failed`. Clicking **MarkFlow** returns you to **Fast Entry**.
- **Mode Navigation Box:** Four evenly accessible tabs:
  - **Setup** — Sheet configuration, presets, validation rules, and row headers.
  - **Fast Entry** — High-speed single-row entry monitor (desktop keyboard or mobile keypad).
  - **Echo Check** — Sequential visual verification replay.
  - **Full Sheet** — Spreadsheet-style multi-row table, search filter, and sheet switcher.
- **Toolbar Box:**
  - **Undo / Redo** (`Ctrl+Z` / `Ctrl+Shift+Z` or `Ctrl+Y`)
  - **Shortcuts (`?`)** *(visible on larger screens)*, **Password & Auto-Lock Settings** (shield icon), **Lock** (`Ctrl+Shift+L`), **Getting started** guide
  - **Theme selector:** `System` / `Light` / `Dark` (`Ctrl+L`)
  - **CSV quick download** (`Ctrl+D`) with a dropdown menu containing `.csv`, `.xlsx`, `.xls`, **Backup Workspace (.json)**, and **Restore Workspace... (.json)**
  - **Export & Finish:** Opens the finalization modal to verify, download files, and erase local browser data.

> **[Screenshot Placeholder — `docs/images/topbar-layout.png`]**
> *Capture: Unlocked TopBar in desktop view (`1280×800`) and mobile view (`390×844`) illustrating Identity, Navigation tabs, and Toolbar containers.*

---

## 3. Setting Up a Marksheet (`Setup`)

Before entering scores, review or configure your sheet in **Setup**:

1. **Exam / Batch Name:** Used as the sheet title and the base filename for exports (default: `Exam Script Batch`, or `PHY201 Midterm Scripts` placeholder).
2. **Quick Presets:**
   - **Preset: ID + Score** — `Student ID` (Last Digits mode, prefix `2106`, last `3` digits) + `Score` (`0–100`, `Absent`, `Cancelled`, `Expelled`).
   - **Preset: ID + Q1–Q4** — `Script SL` (Sequential from `2106001`) + `Q1`, `Q2`, `Q3`, `Q4`.
   - **Preset: Last-Digits ID** — `Script ID` (Last Digits mode, prefix `2106`, last `3` digits) + `Marks`.
   > If switching presets will remove or change columns containing entered data, MarkFlow asks you to confirm and summarizes which columns are preserved or dropped.
3. **Number of Columns & Reordering:** Use **− / +** or type a column count, or use each column card's **Up**, **Down**, and **Delete** buttons. Removing non-empty columns or changing modes on populated columns triggers a safety confirmation.
4. **Column Modes:**
   - **Standard:** Manual entry for marks, IDs, or text.
   - **Sequential:** Automatically fills values across rows using `Prefix` + padded number (`Start Number`, `Step`, `Min Digits (Pad)`), with a live preview (e.g., `2106001, 2106002, 2106003...`).
   - **Last Digits (`suffix`):** Repeats a `Fixed Prefix` (e.g., `20260`) on every row so you only type the last `N` digits (`1–10`). Supports `Zero-pad to N digits` and `Auto-advance after N digits typed` (digits shift left as you type so typing `42` yields `...042` if zero-padded to 3 digits). Allowed keywords override the prefix cleanly.
   - **Calculated:** Automatically computes totals from other columns (see [Section 6](#6-calculated-columns-sum-best-n-weighted-sum)).
5. **Column Verification & Validation Options** *(for non-calculated columns)*:
   - **Student ID / Identifier column:** Enables duplicate ID detection across rows (auto-enabled for columns whose names suggest ID/Roll/Reg/Script unless changed).
   - **Required (flag missing values):** Flags blank cells in populated rows during verification.
   - **Enable input validation:**
     - Optional `Min Value` and `Max Value` (decimals allowed)
     - `Whole numbers` (`integerOnly`)
     - `Block Enter if invalid` (keeps focus in the cell until valid when checked)
     - **Allowed Text Keywords:** Comma-separated non-numeric exceptions (one-click button adds `Absent, Cancelled, Expelled`).
     - **Show on Fast Entry keypad:** Select which allowed keywords appear as 1-tap buttons above the mobile keypad.
     - **Numeric value for calculations:** Map non-numeric keywords (e.g., `Absent → 0`) if a calculated column references this column.
6. **Row Headers & Entry Preferences:**
   - **Initial Number of Rows** (`1–2000`; rows can also be added anytime during entry).
   - **Row Header Style:** **Auto Numbered** (custom prefix like `SL No.` → `SL No. 1, SL No. 2...`) or **Custom Row Headers List** (paste one header per line, such as `2106001 - Alice`).
   - **Include row headers as first column in CSV / Excel exports:** Checked or unchecked per sheet.
   - **Re-populate sequential columns from start number:** Available when editing an existing sequential sheet (with overwrite confirmation if values exist).
7. Click **Start Fast Entry** (or **Apply & Open Entry**).

> **[Screenshot Placeholder — `docs/images/setup-view.png`]**
> *Capture: Setup screen showing Exam / Batch Name, Presets, Column Headers & Entry Rules cards, and Row Headers section.*

---

## 4. Importing Existing Spreadsheets

Click **Import CSV / Excel** (from Welcome, Setup, or Full Sheet) to load `.csv`, `.tsv`, `.txt`, `.xlsx`, or `.xls` files (up to `10 MB`).

- Choose which worksheet to import (for multi-sheet Excel workbooks).
- Confirm or override the **Header row** (`No header row` or `Row 1–10`).
- Review any warnings (e.g., duplicate headers, missing headers, formula cached values, merged cells, or truncated columns beyond 32).
- Choose **New sheet** or **Replace current** (requires confirmation if replacing a populated sheet).
- Click **Import N Entries** or **Headers Only / Template Only**.

See the [Import & Export Guide](./IMPORT_EXPORT.md) for complete format and edge-case rules.

---

## 5. Fast Data Entry (`Fast Entry`)

**Fast Entry** displays one row at a time in large, tabular-monospace typography so your eyes stay locked on the script in front of you.

> **[Screenshot Placeholder — `docs/images/fast-entry-desktop.png`]**
> *Capture: Desktop Fast Entry monitor showing the Column Selection panel, active row card (`Enter`, `Tab`, `Prev Row`, `Next Row`), validation range badge, and bottom shortcut hints.*

### Choosing Which Columns to Enter
The **Fast Entry columns** checkbox bar at the top lets you choose which non-calculated columns receive keyboard/keypad focus:
- Sequential columns default to **unchecked** (`skipSequentialInEntry`), while manual/last-digits columns start **checked**.
- Unchecked columns stay visible as dimmed read-only previews for context, and cursor advancement (`Enter` / `Tab` / auto-advance) skips straight over them.
- Calculated columns are always read-only and skipped automatically during entry.

### Desktop Entry Workflow
- Type a value and press **`Enter`** or **`Tab`** to advance to the next selected column (or the first selected column of the next row; pressing `Enter` on the last row automatically adds a new row).
- Press **`Shift + Enter`** or **`Shift + Tab`** to step backward.
- Press **`Backspace`** on an empty cell to jump directly back to the previous cell.
- Use **`↑` / `↓`** for the previous/next row in the same column, or **`Ctrl + G`** (`Cmd + G` on Mac) / **Go to Row...** to jump to a row number. Click **Latest** to jump to the final existing row.

### Mobile Entry Keypad
On screens narrower than `768px`, Fast Entry provides a sticky onscreen keypad at the bottom:

> **[Screenshot Placeholder — `docs/images/fast-entry-mobile-keypad.png`]**
> *Capture: Mobile Fast Entry view (`390×844`) showing the compact 4-column numeric keypad (`<= 50dvh`), row navigation bar (`Prev`, `Next`, `Latest`, `Row`), optional keyword shortcut row, and Settings gear menu.*

- **Row Navigation Row:** `Prev`, `Next`, `Latest`, and `+ Row`.
- **Optional Keyword Shortcut Row:** Displays 1-tap buttons for keywords enabled in Setup (buttons disabled if the active cell's column does not allow that keyword).
- **Compact 4-Column Numeric Key Area (`<= 50dvh`):**
  - Digits `0–9`, `Backspace`, `Clear` (clears current cell), `.` (decimal point, disabled in Last Digits mode), and a 2-row tall **Enter** button.
  - **Gear Icon (`⚙`) Menu** (bottom-left): Switch between:
    - **Custom Numpad** (onscreen number pad — avoids phone soft-keyboard jumping)
    - **ABC** (opens device alphabetic keyboard)
    - **123** (opens device numeric keyboard)
    - **Minimize keypad** (collapses to a compact **Show Keypad** pill at the bottom-right so you can view the entire card, especially on short landscape screens).

---

## 6. Calculated Columns (`Sum`, `Best N`, `Weighted Sum`)

Calculated columns update live across **Fast Entry**, **Echo Check**, **Full Sheet**, and exports whenever source scores change.

### Supported Operations
1. **Sum of selected columns:** Adds all non-blank numeric values across chosen source columns.
2. **Best N of selected columns:** Sorts non-blank numeric values from highest to lowest and sums the top `N` values.
3. **Weighted sum:** Multiplies each selected source column's value by its configured weight (default `1`) and sums the results.

### Important Calculation Behavior
- **Blank cells are skipped** (ignored, not treated as `0`). If all selected sources are blank on a row, the calculated cell remains blank.
- **Keyword mapping:** Non-numeric text like `Absent` raises a calculation error (`Unmapped keyword "..."`) **unless** you assign it a numeric value (e.g., `0`) under the source column's validation settings.
- **Decimal precision:** Choose `Auto (clean decimals)` (up to 6 significant decimal digits with floating-point noise trimmed) or fixed `0`, `1`, `2`, or `3` decimal places.
- **Circular dependency protection:** MarkFlow prevents circular references (`A -> B -> A`).
- **Quick Editing from Full Sheet:** Click **Edit/Insert Calculated Column** above the Full Sheet table to add or adjust a calculated column without leaving the sheet grid.

---

## 7. Full Sheet Review & Multi-Sheet Management (`Full Sheet`)

**Full Sheet** gives you a spreadsheet-style overview of the active batch:

- **Search / Filter:** Type in `Filter rows or IDs...` to filter rows by row header or any cell content.
- **Inline Editing:** Edit any non-calculated cell directly in the grid (all edits support Undo/Redo). Calculated cells show a `Calc` badge and are read-only.
- **Jump Back to Fast Entry:** Click any row number (`1`, `2`, `3`...) or select a cell and click **Edit Row N in Fast Entry**.
- **Append Row:** Adds a new row at the bottom.
- **Multi-Sheet Workspace:** Use the batch dropdown to switch between saved sheets, click **New Sheet** to create another sheet in the same encrypted workspace, or delete an extra sheet (when more than one exists).
- **Direct Table Exports & Backups:** Export `CSV`, `XLSX`, `XLS`, or click **Backup Workspace** / **Restore Backup**.

> **[Screenshot Placeholder — `docs/images/full-sheet-view.png`]**
> *Capture: Full Sheet grid view showing Verification Summary banner, search filter, multi-sheet switcher, Edit/Insert Calculated Column button, and spreadsheet table.*

---

## 8. Echo Check Visual Verification (`Echo Check`)

**Echo Check** helps you visually verify entered values one cell at a time against physical answer scripts or mark sheets—without eyestrain from scanning dense spreadsheet rows.

> **Important Note (No Audio / No Speech):** Echo Check is **strictly visual**. It does **not** include text-to-speech, audio read-aloud, or spoken column abbreviations.

> **[Screenshot Placeholder — `docs/images/echo-check-view.png`]**
> *Capture: Echo Check Sequence view showing column selection checkboxes, Display Duration / Pause sliders, large active value card, row context strip underneath, and playback footer.*

### How to Run Echo Check
1. Open the **Echo Check** tab (`Ctrl+E`).
2. Under **Echo Check columns**, check the columns you want to review. All column modes (`Standard`, `Last Digits`, `Sequential`, and `Calculated`) appear here—`Standard`, `Last Digits`, and `Calculated` columns start **checked**, while `Sequential` columns start **unchecked**. Unchecked columns are skipped during playback and duplicate-ID summary counts.
3. Adjust timing sliders:
   - **Display Duration (Speed):** `0.3s` to `4.0s` (default `1.2s`).
   - **Pause Between Items:** `0.0s` to `3.0s` (default `0.2s`) — briefly displays `—` between consecutive cells so identical back-to-back scores (e.g., `18` followed by `18`) are easy to notice.
4. Optional: Enter a row number in **Jump to Row** and click **Go**, or click **Prev invalid / Next invalid** in the header if errors exist.
5. Click **Start Echo Check** (or press **`Space`**).
6. Use **`←` / `→`** (or **Prev / Next**) to step manually, **Restart** to return to item `#1`, or press **`E`** (or click **Fix Value (E)** / click the displayed number) to pause and edit a mistaken entry inline.

---

## 9. Verification Checks & Warnings

MarkFlow continuously checks populated rows (up to the last row with entered non-sequential data) for:

- **Invalid values:** Out-of-range numbers, decimals in whole-number columns, or unrecognized text not listed in Allowed Keywords.
- **Calculation errors:** Unmapped keywords in calculated source cells, circular formulas, or corrupted calculation sources.
- **Duplicate IDs:** Checks columns marked as `Student ID / Identifier column` (trimmed, case-insensitive, while **preserving leading zeros** so `0042` and `42` are treated as distinct IDs).
- **Missing required values:** Blank cells in columns marked `Required`.
- **Incomplete rows:** Populated rows with at least one blank non-calculated cell.

In **Full Sheet**, the **Verification Summary** banner provides **Next Invalid**, **Next Calc Error**, **Next Duplicate**, **Next Missing Required**, and **Next Incomplete Row** buttons, plus an expandable **Per-column completion** breakdown.

---

## 10. Exporting & Finishing (`Export & Finish`)

You can download copies at any time via the Top Bar **CSV** menu (`Ctrl+D`) or inside **Full Sheet**. If verification issues exist, MarkFlow alerts you with options to **Review in Full Sheet** / **Jump to First Issue** or **Export Anyway**.

When your examination entry session is complete, click **Export & Finish** in the Top Bar:

> **[Screenshot Placeholder — `docs/images/export-finish-modal.png`]**
> *Capture: Export & Finish (`DoneModal`) dialog showing pre-export verification status, per-sheet CSV/XLSX buttons, Download All Sheets (.xlsx), and the local data erasure confirmation.*

1. **Step 1 — Export Your Files:**
   - Review the **Pre-export verification summary** (expandable if any sheet has warnings).
   - For multi-sheet workspaces, click **Download All Sheets (.xlsx)** or export individual sheets as **CSV** or **XLSX**. Each sheet tracks whether its latest revision has been exported (`Exported` vs `Not yet exported`).
2. **Step 2 — Clear Local Browser Data:**
   - Confirm that you have saved and checked your downloaded files (`I have saved my exported files and verified them`) and click **Clear All Local Data & Finish** to erase both encrypted vault slots, the vault pointer, and any legacy storage keys from the browser.
   - If not all sheets have been exported yet, MarkFlow warns you and requires an explicit confirmation before erasing without exporting.

---

## 11. Workspace Passwords, Locking & JSON Backups

- **Lock Immediately:** Click **Lock** in the Top Bar or press **`Ctrl+Shift+L`** (`Cmd+Shift+L`). Any pending save flushes first, in-memory sheets and key material are cleared, and MarkFlow returns to the neutral **Protected Workspace** lock screen.
- **Auto-Lock Timer:** Click the shield icon (**Password & Auto-Lock Settings**) in the Top Bar to change your inactivity timeout (`2`, `5`, `10`, `15 minutes`, or `Off`) or **Change password**.
- **Password Rules:** Minimum **5 characters**. There is **no password reset or recovery backdoor**.
- **Full Workspace Backup (`.marks-backup.json`):** Use **CSV dropdown → Backup Workspace** (or **Backup Workspace** in Full Sheet) to save all sheets, settings, and row headers in one portable JSON file.
  - **Security Warning:** `.marks-backup.json` backup files are **NOT password-encrypted**—they are readable JSON files. Store and transfer them securely.

---

## 12. Using MarkFlow Safely on a Shared Computer

If you enter examination marks on a shared department, lab, or office computer:
1. Always set a strong, unique workspace password when creating or importing a workspace.
2. Keep the **5-minute** (or **2-minute**) Auto-Lock enabled if you may step away from the desk.
3. Press **`Ctrl+Shift+L`** (or click **Lock**) before walking away temporarily.
4. When finished, always use **Export & Finish** → **Clear All Local Data & Finish** so encrypted recovery copies do not remain on the shared machine.
5. Remember to also remove or move downloaded `.csv`, `.xlsx`, `.xls`, and `.marks-backup.json` files off the shared Downloads folder (e.g., to your USB drive or secure institutional drive) and empty the Recycle Bin / Trash if needed.

---

## 13. Troubleshooting

- **Forgot workspace password:** Passwords cannot be recovered or reset. Unless you saved an unencrypted `.marks-backup.json` backup or previously exported `.csv`/`.xlsx` files, your only option on the lock screen is **Discard previous workspace** (which permanently deletes local encrypted data).
- **"Saved Workspace Unreadable" (`corrupted`) error:** Browser storage was partially damaged or modified outside MarkFlow. Restore from a `.marks-backup.json` file using **Restore Workspace Backup (.json)**, or click **Discard Damaged Data & Start Fresh**.
- **Save failed / localStorage quota warning:** Browser storage for the site may be full or blocked (e.g., strict private browsing or exceeded ~5–10 MB `localStorage` quota). Immediately use **Download Full Backup (.json)** or **Export Active CSV** shown in the red error banner so you do not lose unsaved marks.
- **Spreadsheet opens garbled numbers / lost leading zeros in Excel:** Re-export as `.xlsx` (where MarkFlow marks `0`-prefixed IDs and `12+` digit IDs as text) or import the UTF-8 `.csv` via Excel's **Data → From Text/CSV** (`65001: Unicode (UTF-8)`) wizard.
- **Mobile keypad covers screen in landscape:** Open the **⚙ Gear** menu on the bottom-left of the keypad and choose **Minimize keypad** (you can restore it anytime via **Show Keypad**).
- **Web Crypto error on an HTTP URL:** Browser encryption (`crypto.subtle`) requires `https://` or `http://localhost`. Use the official HTTPS URL (`https://ssajarif.github.io/MarkFlow/`) or `localhost`.
