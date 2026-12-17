# Frequently Asked Questions (FAQ)

### 1. Does MarkFlow send my student marks anywhere?
**No.** MarkFlow runs completely offline inside your web browser. Inspection of the client source code confirms zero `fetch`, `XMLHttpRequest`, WebSocket, database sync, or analytics calls, and all fonts are bundled locally. Your sheets never leave your device unless you manually download and share an export or backup file.

---

### 2. What happens if I close my browser or lose power mid-session?
After every change, MarkFlow queues a **300 ms** debounced encrypted save into two alternating `localStorage` slots (`marks_entry_vault_a_v1` and `marks_entry_vault_b_v1`). When you reopen the page on the same browser/device, MarkFlow detects your unfinished encrypted workspace and asks for your password to restore all sheets, cursor positions, and settings.

---

### 3. Does Echo Check read marks aloud using text-to-speech?
**No.** Echo Check is **strictly visual**. It steps through selected cells on screen at your chosen Display Duration (`0.3s–4.0s`) and Pause Between Items (`0.0s–3.0s`) so you can compare entered values visually against paper scripts. There is no Web Speech API, audio synthesis, or spoken abbreviation playback in the current application. *(Note: `metadata.json` in the repository still contains a legacy template description mentioning text-to-speech, which does not reflect the implemented app.)*

---

### 4. Can multiple teachers edit the same marksheet together at the same time?
**No.** MarkFlow is a single-browser, offline application with no backend server, accounts, or real-time synchronization. To hand off or merge work across devices, export spreadsheets (`.xlsx`/`.csv`) or download a `.marks-backup.json` file and move it manually.

---

### 5. What if I forget my workspace password?
**There is no password reset or recovery backdoor.** Passwords are never saved anywhere—only an AES-256-GCM ciphertext derived from your password via PBKDF2-SHA256 (`600,000` iterations). If you forget your password, local encrypted data cannot be recovered unless you previously saved an external `.marks-backup.json` file or exported `.csv`/`.xlsx` files. Otherwise, you can only click **Discard previous workspace** on the lock screen to clear storage and start fresh.

---

### 6. Can I use MarkFlow on a shared department or lab computer?
**Yes, with proper end-of-session habits:**
1. Set a strong password (minimum 5 characters) when creating your workspace.
2. Keep Auto-Lock enabled (default **5 minutes**) and press **`Ctrl+Shift+L`** (or click **Lock**) before stepping away.
3. Click **Export & Finish** when done, download and verify your spreadsheets, then click **Clear All Local Data & Finish** to erase both encrypted vault slots from the browser.
4. Remove exported files (including any unencrypted `.marks-backup.json` backups) from the shared computer's Downloads folder.

---

### 7. Why does my mobile keyboard switch or disappear during Fast Entry?
On screens narrower than `768px`, Fast Entry defaults to MarkFlow's built-in compact **Custom Numpad** (`<= 50dvh`) so your device's virtual keyboard does not jump up and cover the active marks row. To enter letters or switch keyboards, tap the **Gear (`⚙`)** button at the bottom-left of the keypad and choose **ABC**, **123**, **Custom Numpad**, or **Minimize keypad**.

---

### 8. How does Last Digits (`suffix`) mode work?
When a student/script ID shares a common prefix (such as `2106001`, `2106002`, `2106145`), configure the column as **Last Digits**, set Fixed Prefix to `2106`, and set Last Digits Count to `3`. During Fast Entry you only type the final digits (`0`, `1`, `5` or `4`, `2`), and digits shift left as you type (`042` → `2106042`). Enabling **Auto-advance after N digits typed** moves automatically to the next column as soon as all trailing digits are entered.

---

### 9. How do Calculated columns treat blank cells and words like `Absent`?
- **Blank source cells are ignored** (not treated as `0`). If every source cell for a row is blank, the calculated cell remains blank.
- **Words like `Absent` or `Expelled`:** If a calculated column points to a source cell containing a non-numeric keyword, it flags a calculation error (`Unmapped keyword "Absent"`) *unless* you map that keyword to a numeric value (for example, `Absent → 0`) under the source column's **Numeric value for calculations** in **Setup**.

---

### 10. Why did Excel lose my leading zeros (`0042` → `42`) or change a 12-digit ID to `2.106E+11`?
Excel automatically strips leading zeros and converts long numbers to scientific notation when opening plain `.csv` files directly. Export as **`.xlsx`** (where MarkFlow explicitly stores `0`-prefixed IDs and `12+` digit numeric IDs as text strings) or use Excel's **Data → From Text/CSV** import wizard (`UTF-8`) and set the ID column type to **Text**.

---

### 11. What happens to formulas if I import an `.xlsx` spreadsheet?
MarkFlow imports **cached calculated values only**, never Excel formula expressions (`=SUM(...)`). If a formula cell in your workbook had no cached value saved by Excel, it imports blank with a warning. When MarkFlow exports back to `.xlsx`/`.xls`/`.csv`, calculated columns export their final computed text values rather than Excel formulas.

---

### 12. Are `.marks-backup.json` workspace backups encrypted?
**No.** Downloaded `.marks-backup.json` files contain your sheets, row headers, and settings in **plain JSON** so they can be restored even if you switch computers or forget a browser password. Keep backup files private and delete temporary copies from shared drives.

---

### 13. Can I select which columns appear in Fast Entry and Echo Check?
**Yes.** Both **Fast Entry** and **Echo Check** include a column selection checkbox bar at the top:
- In **Fast Entry**, checked columns are visited in order when pressing `Enter`/`Tab`; unchecked columns remain visible as dimmed previews (sequential columns default to unchecked).
- In **Echo Check**, only checked eligible columns are included in timed playback and duplicate-ID checks (`selected of eligible selected · Unchecked columns are skipped`).

---

### 14. Why does MarkFlow warn about HTTPS / `crypto.subtle` on some addresses?
MarkFlow uses the browser's native Web Crypto API (`crypto.subtle`) for AES-256-GCM encryption. Browsers restrict `crypto.subtle` to **secure contexts** (`https://...` or `http://localhost`). Always access the live HTTPS deployment (`https://ssajarif.github.io/MarkFlow/`) or run locally on `http://localhost:3000`.
