# Import & Export Guide

MarkFlow parses and generates spreadsheets completely offline inside your browser—no files are uploaded to external servers.

---

## 1. Importing Spreadsheets (`CSV`, `TSV`, `TXT`, `XLSX`, `XLS`)

You can import files from the **Welcome / Recovery** screen, **Setup** (`Import CSV / Excel`), or **Full Sheet** (`Import CSV / Excel`).

### Supported Formats & Hard Limits

| Property | Limit / Rule |
| :--- | :--- |
| **Supported Extensions** | `.csv`, `.tsv`, `.txt`, `.xlsx`, `.xls` |
| **Max File Size** | `10 MB` (`10 * 1024 * 1024` bytes) |
| **Max Worksheets per Workbook** | `25` non-empty worksheets |
| **Max Rows per Sheet** | `50,000` rows (after outer margin trimming) |
| **Max Columns per Sheet** | `500` parsed columns during parsing; **up to `32` columns imported** into a MarkFlow sheet (with a warning if truncated) |
| **Max Cells per Sheet** | `500,000` cells |

> **File Signature & Encryption Checks:**
> - Binary NUL bytes (`\u0000`) are rejected for text files (`.csv`, `.tsv`, `.txt`).
> - `.xlsx` files must start with a ZIP header (`PK`) and encrypted OLE compound files are rejected with a clear message asking you to remove password protection before importing.
> - `.xls` files must match OLE2, BIFF, or ZIP container headers.

---

### Delimiters, Encoding & Special Text Handling

- **UTF-8 & Unicode Preservation:** UTF-8 text—including accented characters and non-Latin scripts such as Bengali digits/text—is decoded cleanly. Any leading UTF-8 BOM (`\uFEFF`) is automatically stripped.
- **CSV / TSV / TXT Delimiter Detection:**
  - `.tsv` files are parsed as tab-delimited.
  - `.txt` files inspect the first non-empty line: if tabs (`\t`) are present, they parse as tab-delimited; otherwise comma-delimited RFC-style CSV parsing is used (handling quoted commas, doubled quotes `""`, and multiline quoted fields).
  - `.csv` files parse with quote-aware comma splitting across `\r\n`, `\n`, or `\r` line endings.
- **Leading Zeros Preserved (`"0042"`):** Spreadsheet cells stored as text or formatted values stay strings (`cell.w` or formatted value), keeping leading zeros intact where present in the file.
- **Numeric Formatting & Scientific Notation:** Unformatted numeric values expand scientific notation strings (e.g., `1e5` → `100000`) when safe. Values of `16+` digits trigger a warning because Excel's underlying IEEE-754 floating-point numbers lose precision beyond 15 significant digits if the source column wasn't stored as text.
- **Outer Empty Margin Trimming:** Completely empty leading/trailing rows and columns around the table are trimmed, while **internal blank rows and blank columns inside the data block are preserved** (and surfaced as warnings in the import preview).

---

### Formulas, Errors, Merged Cells & Dates

- **Formulas (`SUM`, etc.):** MarkFlow **never imports or re-evaluates Excel formula expressions**.
  - If a formula cell has a cached result saved in the file, MarkFlow imports the cached value and shows an informational notice (`Importing cached calculated values for N formula cells...`).
  - If a formula cell has no cached value (e.g., never calculated before saving), it imports as blank and triggers a warning.
- **Excel Error Cells:** Cells containing Excel errors (`#DIV/0!`, `#VALUE!`, `#REF!`, `#NAME?`, `#N/A`, `#NUM!`, `#NULL!`) import as blank with a warning count.
- **Merged Cells:** Only the top-left cell of a merged region holds a value; trailing merged cells are empty and a warning notes how many merged regions were detected.
- **Dates:** Formatted cell display strings (`cell.w`) are read directly; Excel serial dates without formatted text display are parsed via SheetJS (`cellDates: false`).

---

### Import Preview & Confirmation Workflow

> **[Screenshot Placeholder — `docs/images/import-modal.png`]**
> *Capture: Import CSV / TSV / Excel modal showing worksheet selector, Header Row dropdown, warnings list, 5-row data preview, and "Import N Entries" / "Headers Only" buttons.*

1. **Worksheet Selector:** Appears when an Excel workbook has more than one non-empty sheet (completely empty sheets are skipped and reported).
2. **Header Row Auto-Detection & Override:** MarkFlow inspects Row 1 (`suggestedHasHeader`):
   - If Row 1 looks like text headers (non-numeric strings, including Bengali/Latin letters), it suggests **Row 1 (first row)**.
   - If Row 1 contains numeric data, it suggests **No header row (all rows are data)**.
   - You can override this manually (`No header row` or `Row 1` through `Row 10`).
3. **Import Mode:**
   - **Headers Only (0 Entries)** / **Template Only (0 Entries):** Creates columns and column rules with empty rows ready for fresh Fast Entry.
   - **Import N Entries:** Imports both column headers and all data rows below the header row.
4. **Destination (`New sheet` vs `Replace current`):** If your active sheet already has data, MarkFlow defaults to **New sheet**. Choosing **Replace current** requires ticking an explicit overwrite confirmation checkbox.
5. **Post-Import Setup Check:** Imported sheets open in **Setup**. If any column headers were blank (`missingHeaderCount > 0`), `setupCompleted` remains `false` so you are prompted to name the blank headers before starting Fast Entry. MarkFlow also automatically detects likely ID columns (`id`, `roll`, `reg`, `script`, `code`, `matric`) and marks them as Identifier columns.

---

## 2. Exporting Spreadsheets (`CSV`, `XLSX`, `XLS`)

You can export from:
- The **Top Bar** (`CSV` button / `Ctrl+D`, or dropdown menu for `.csv`, `.xlsx`, `.xls`)
- The **Full Sheet** view (`CSV`, `XLSX`, `XLS` buttons)
- The **Export & Finish** modal (`Download All Sheets (.xlsx)`, per-sheet `CSV`, per-sheet `XLSX`)

If the sheet has active verification issues (invalid values, calculation errors, duplicate IDs, or missing required values), MarkFlow shows an alert dialog letting you **Review in Full Sheet** / **Jump to First Issue** or **Export Anyway** without modifying your data.

### Export Format Details

| Format | Details & Behavior |
| :--- | :--- |
| **CSV (`.csv`)** | UTF-8 with BOM (`\uFEFF`) so Excel opens UTF-8 characters properly; `CRLF` (`\r\n`) line endings; RFC-4180 quoting (`"..."` with `""` escaping). **Neutralizes formula injection** (see below). |
| **Excel Workbook (`.xlsx`)** | Generated via SheetJS (`xlsx`). Supports single-sheet download or combined multi-sheet workbook (`Download All Sheets`). **Preserves leading-zero IDs** (`/^0\d+$/`) and **long numeric IDs (`12+` digits)** as Excel string cells (`t: 's'`) so Excel does not strip zeros or turn roll numbers into scientific notation (`2.106E+11`). |
| **Legacy Excel (`.xls`)** | Generated via SheetJS BIFF8 writer. Enforces Excel 97–2003's **256-column limit** (including the row header column if enabled). |

### Important Export Details

- **Calculated Columns Export Values Only:** Calculated columns export their computed string results—MarkFlow does **not** write Excel `=SUM(...)` formulas or custom cell styling/borders into `.xlsx`/`.xls` files.
- **Row Header Column Toggle:** Controlled per sheet in **Setup** (`Include row headers as first column in CSV / Excel exports`). When enabled, the first column header is `"Row Header"` followed by each row's label (e.g., `SL No. 1` or custom header).
- **Trailing Blank Row Trimming:** Exports include rows up to the last row containing any non-blank value (preserving at least 1 row if the sheet is completely empty).
- **CSV Formula Injection Neutralization:** Before writing a CSV cell, MarkFlow trims/inspects leading characters `=`, `+`, `@`, `\t`, `\r`, or `-`.
  - **Negative numbers** matching `/^-?\d+(\.\d+)?$/` (like `-2.5` or `-10`) are **preserved untouched** as plain numbers.
  - Dangerous formula/command prefixes (e.g., `=HYPERLINK(...)`, `+cmd`, `-1+1`) are prefixed with an apostrophe (`'`) so spreadsheet programs treat them as harmless text.
- **Safe Filenames & Worksheet Tab Names:**
  - Downloaded filenames sanitize reserved filesystem characters (`<>:"/\|?*`) and spaces into underscores (e.g., `PHY201_Midterm.csv`, `MarkFlow_All_Sheets_YYYY-MM-DD.xlsx`).
  - Excel worksheet tab names strip `[ ] : * ? / \`, truncate to `31` characters, and deduplicate identically named sheets (`Sheet (2)`, `Sheet (3)`).

---

## 3. Recommended Pre- & Post-Import Checklist

1. **Before importing an `.xlsx` file:** If the file is password-protected, unprotect it in Excel/LibreOffice first; if it uses Excel formulas, open and save it once so cached formula values are populated.
2. **During import preview:** Check whether Row 1 was detected as a header row and check the warning box for duplicate column names, missing headers, or precision warnings on `16+` digit numbers.
3. **Immediately after importing:** Review column modes, validation bounds, and `Student ID / Identifier column` checkboxes in **Setup**, then check **Full Sheet**'s Verification Summary before entering new scores.
