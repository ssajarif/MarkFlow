# Keyboard Shortcuts & Mobile Keypad Controls

MarkFlow is designed for high-speed, eyes-on-paper marks entry on desktop keyboards and efficient single-thumb entry on mobile phones.

*(On macOS, `Ctrl` in global and row-jump shortcuts also works with `Cmd` / `⌘` because the handler checks `ctrlKey || metaKey`.)*

---

## 1. Fast Entry Shortcuts (`Fast Entry` Mode)

| Shortcut | Action |
| :--- | :--- |
| **`Enter`** or **`Tab`** | Save current cell and advance to the next selected column (or first selected column of the next row; auto-adds a new row when at the bottom). *Blocked if validation has `Block Enter if invalid` enabled and the current value is invalid.* |
| **`Shift + Enter`** or **`Shift + Tab`** | Move immediately to the previous selected cell (or last selected column of the previous row). |
| **`Backspace`** | Delete the last character; **when the cell is already empty**, jump directly back to the previous selected cell. |
| **`ArrowUp` (`↑`) / `ArrowDown` (`↓`)** | Move to the same column in the previous or next row. |
| **`ArrowLeft` (`←`) / `ArrowRight` (`→`)** | Jump to the previous or next selected cell when the text cursor is at the start (`←`) or end (`→`) of the value. *(In Last Digits mode, `←` / `→` jump directly between cells.)* |
| **`Ctrl + G`** *(or `Cmd + G`)* | Open the **Go to Row** prompt to jump directly to a row number. |

---

## 2. Echo Check Shortcuts (`Echo Check` Mode)

*(Inactive while typing inside an input field or inline edit box.)*

| Shortcut | Action |
| :--- | :--- |
| **`Space`** | Play or pause automatic Echo Check progression. |
| **`ArrowLeft` (`←`) / `ArrowRight` (`→`)** | Pause playback and step backward or forward by one item. |
| **`E`** | Pause playback and open inline editing (`Fix Value`) for the currently displayed value *(disabled on read-only calculated cells)*. |
| **`Escape`** *(while editing inline)* | Cancel inline edit without saving changes. |

---

## 3. Global Workspace & Export Shortcuts

| Shortcut | Scope | Action |
| :--- | :--- | :--- |
| **`Ctrl + L`** *(or `Cmd + L`)* | Anytime (locked or unlocked) | Cycle theme: `System` → `Light` → `Dark`. |
| **`Ctrl + Z`** *(or `Cmd + Z`)* | Unlocked, no modal open | Undo last edit (cell edit, added row, setup change, calculated column change). *Ignored inside non-cell text fields like Search or Setup inputs so browser text undo works normally.* |
| **`Ctrl + Shift + Z`** or **`Ctrl + Y`** | Unlocked, no modal open | Redo last undone edit. |
| **`Ctrl + D`** *(or `Cmd + D`)* | Unlocked | Download CSV of the active sheet immediately (shows warning dialog if verification issues exist). |
| **`Ctrl + E`** *(or `Cmd + E`)* | Unlocked | Toggle between **Fast Entry** and **Echo Check**. |
| **`Ctrl + Shift + G`** | Unlocked | Toggle between **Full Sheet** and **Fast Entry**. |
| **`Ctrl + Shift + L`** | Unlocked | Lock workspace immediately and return to the password screen. |
| **`Ctrl + /`** or **`?`** | Unlocked | Open or close the **Keyboard Shortcuts** dialog (`?` applies when not typing in an input/select/textarea). |
| **`Escape`** | Any open modal | Close the active modal dialog (when not busy encrypting/exporting). |

---

## 4. Mobile Fast Entry Onscreen Keypad (`< 768px`)

On mobile devices and narrow viewports (`< 768px`), Fast Entry replaces desktop footer buttons with a sticky bottom control dock:

### Row Navigation Toolbar
Single 4-button row above the keypad:
- **`Prev`** — Previous row (`row - 1`)
- **`Next`** — Next row (`row + 1`)
- **`Latest`** — Jump to the last existing row
- **`+ Row`** — Append a new row and focus its first selected column

### Optional Keyword Shortcut Row
If the sheet configures any **Show on Fast Entry keypad** keywords in Setup (e.g., `Absent`, `Cancelled`, `Expelled`), a single wrap-friendly bar of 1-tap buttons appears between the navigation toolbar and the numeric keys. Buttons that do not apply to the currently active column appear dimmed and disabled.

### Compact 4-Column Numeric Key Area (`<= 50dvh`)
| Col 1 | Col 2 | Col 3 | Col 4 |
| :---: | :---: | :---: | :---: |
| `7` | `8` | `9` | `Backspace` (`⌫`) |
| `4` | `5` | `6` | `Clear` |
| `1` | `2` | `3` | **`Enter`** *(spans rows 3–4 vertically)* |
| **`⚙`** *(Gear)* + **`0`** | *(shared across cols 1–2)* | `.` *(disabled in Last Digits mode)* | *(Enter continued)* |

- Key heights stay compact (`40px–46px` on normal mobile screens, shrinking to `30px–36px` on short landscape screens `<= 500px` height) so the active cell remains visible above the dock.

### Keyboard Settings Menu (`⚙` Gear Icon)
Tap the bottom-left **Gear** button to switch input modes or free vertical space:
- **`ABC`** — Switch to the device's native alphabetic keyboard (`inputMode="text"`).
- **`123`** — Switch to the device's native numeric/decimal keyboard (`inputMode="decimal"` / `"numeric"`).
- **`Custom Numpad`** — Return to MarkFlow's built-in onscreen keypad (also reachable via the **Numpad** button when using a native keyboard).
- **`Minimize keypad`** — Collapses the entire bottom keypad into a floating **Show Keypad** button at the bottom-right corner.
