# Data Privacy & Security

MarkFlow is designed for handling confidential student examination marks on personal and shared office computers without relying on cloud servers or user accounts.

---

## 1. Offline Execution & Zero Network Transmission

Inspection of the MarkFlow source code (`src/` and `index.html`) confirms:
- **No external API calls:** There are zero `fetch`, `XMLHttpRequest`, `axios`, WebSocket, telemetry, or analytics calls in the application runtime.
- **Locally bundled fonts:** `Plus Jakarta Sans` and `JetBrains Mono` are bundled via `@fontsource/*` npm packages—no external font CDN requests are made at runtime.
- **No IndexedDB:** MarkFlow does not use `IndexedDB` or browser extension storage.

> **Important Nuance on Environment Config:** The repository template includes `.env.example` with `GEMINI_API_KEY` and `APP_URL`, and `vite.config.ts` references those variables at build time (`define`), even though the client application code does not use Gemini or backend services. See [Development Guide](./DEVELOPMENT.md#4-environment-configuration-envexample--viteconfigts).

---

## 2. Where Data Is Stored in the Browser

MarkFlow stores data strictly in the browser's **`localStorage`** under the following keys:

| Key | Encrypted? | Purpose |
| :--- | :--- | :--- |
| `marks_entry_vault_a_v1` | **Yes (AES-256-GCM)** | Primary or alternating encrypted workspace snapshot slot A |
| `marks_entry_vault_b_v1` | **Yes (AES-256-GCM)** | Alternating encrypted workspace snapshot slot B |
| `marks_entry_vault_ptr_v1` | No (1 char: `'a'` or `'b'`) | Points to the newest committed valid vault slot |
| `scriptentry_theme` | No | Theme preference (`'system'`, `'light'`, or `'dark'`) |
| `markflow_welcome_dismissed_v1` | No | Remembers whether the first-run welcome guide was dismissed |
| `scriptentry_sessions_v1`, `scriptentry_active_id_v1`, `scriptentry_echo_v1` | No (Legacy only) | Detected only if left by an old pre-encryption version; prompted to migrate & delete on boot |

What is inside the **encrypted payload** (`DecryptedWorkspacePayload v: 1`):
- All sheets (`config`, `rows`, `rowHeaders`, `activeRow`, `activeCol`, `updatedAt`, `setupCompleted`, `revision`)
- Active sheet ID (`activeId`)
- Echo Check timing settings (`displayMs`, `pauseMs`, `includeSequential`)
- Security settings (`inactivityTimeoutMs`)

> Note: Fast Entry / Echo Check per-column checkbox overrides (`fastEntrySelections`, `echoCheckSelections`) and the mobile keypad minimized state are held in memory for the current unlocked session and reset when locking/reloading.

---

## 3. Password & Encryption Implementation (`Web Crypto API`)

MarkFlow encrypts local recovery data in `src/utils/crypto.ts` using browser-native Web Crypto APIs (`crypto.subtle` and `crypto.getRandomValues`):

- **Key Derivation:** `PBKDF2` with `SHA-256`, **`600,000` iterations** (valid accepted envelope range: `100,000–10,000,000`), and a random **16-byte (128-bit) salt** (`crypto.getRandomValues`).
- **Key Handling:** Derives a **non-extractable** `256-bit` `CryptoKey` (`extractable = false`, usages `['encrypt', 'decrypt']`). The password and derived key are never persisted to `localStorage`, `sessionStorage`, or `IndexedDB`.
- **Authenticated Encryption:** **`AES-256-GCM`** with a **128-bit authentication tag** and a fresh random **12-byte (96-bit) IV** generated on every single encryption write.
- **Additional Authenticated Data (AAD):** Canonical string ``1|PBKDF2-SHA256|<iterations>|AES-256-GCM|<base64-salt>`` is passed as `additionalData` and verified against envelope fields before decryption to prevent envelope metadata tampering.
- **Password Policy:** Minimum **5 characters** (`MIN_PASSWORD_LENGTH = 5`); advisory strength tiers (`Too short`, `Weak`, `Fair`, `Strong`) warn users about short or repetitive passwords without blocking legitimate choices.

### Secure Context Requirement (`HTTPS` or `localhost`)
`window.crypto.subtle` is only exposed by browsers in **secure contexts** (`https://...` such as GitHub Pages, or `http://localhost` / `http://127.0.0.1`). If MarkFlow is served over plain `http://` on a LAN IP address, Web Crypto encryption will fail and report an availability error.

---

## 4. Dual-Slot Atomic Persistence & Crash Safety

To avoid corrupting saved marks if a save is interrupted or browser storage hits its quota limit:
1. MarkFlow maintains two slots (`a` and `b`) and writes to the **inactive** slot first.
2. It reads back and validates the written slot before flipping `marks_entry_vault_ptr_v1`.
3. Only after commit does it mirror or keep the backup slot up to date (and during **Change password**, it re-encrypts *both* slots with the new password/IV—or removes any stale old-password backup slot if writing the second copy fails—so no snapshot encrypted with the old password remains).
4. If the primary slot ever appears corrupted on boot, MarkFlow automatically falls back to the secondary slot if valid; if both are unreadable, it pauses on a neutral **Saved Workspace Unreadable** screen (`corrupted`) rather than silently overwriting data.
5. Saves are queued sequentially after a **`300 ms` debounce** with visible status (`Saving...` / `Saved` / `Save failed`).

---

## 5. While Unlocked vs. Locked

- **While unlocked:** Decrypted sheet state and the non-extractable `CryptoKey` handle live in browser memory (`React` state / refs) for fast typing without lag.
- **Neutral locked screen:** When locked, MarkFlow does not display sheet names, row counts, or student marks—only `"An unfinished workspace was found on this computer. Enter your password to continue."`
- **Locking options:**
  - Click **Lock** in the Top Bar or press **`Ctrl+Shift+L`** (flushes pending saves, clears in-memory sessions and key refs immediately).
  - **Auto-Lock Timer:** Configurable (`2`, `5` [default], `10`, `15` minutes, or `Off`) tracking pointer, keyboard, scroll, and touch activity.

---

## 6. No Password Recovery Mechanism

Your workspace password is **never stored anywhere**. There is no reset email, security question, or recovery backdoor. If you forget the password:
- Existing encrypted data in `localStorage` **cannot be decrypted**.
- You can only restore from a previously saved `.marks-backup.json` file or click **Discard previous workspace** to erase the encrypted slots and start over.

---

## 7. Unencrypted Export & Backup Caveats

- **CSV / XLSX / XLS Exports:** Downloaded spreadsheets are **plain, unencrypted files** intended for final submission to institutional systems or spreadsheet software.
- **Workspace Backup Files (`*.marks-backup.json`):** Downloaded JSON backups contain your full sheets, headers, and settings in **plaintext JSON (not password-encrypted)** so they can be restored across devices or if you forget a browser's local password. Treat `.marks-backup.json` files with the same care as unencrypted marks spreadsheets.

---

## 8. Shared-Computer Risks & Proper Cleanup (`Export & Finish`)

Even with AES-256-GCM encryption at rest:
- Anyone walking up to an **unlocked** browser tab before the inactivity timer expires can view or edit your open workspace.
- Anyone accessing your **operating system Downloads folder** can read exported `.csv`/`.xlsx` or `.marks-backup.json` files.

### Recommended End-of-Session Procedure on Shared Computers
1. Click **Export & Finish** in the Top Bar.
2. Download and open/verify your final `.csv` / `.xlsx` files.
3. Check the confirmation box and click **Clear All Local Data & Finish** — this removes both encrypted vault slots (`marks_entry_vault_a_v1`, `marks_entry_vault_b_v1`), `marks_entry_vault_ptr_v1`, and any legacy keys, verifies key removal, clears in-memory state, and confirms: *"All local examination data and encrypted recovery copies have been erased."*
4. Move your downloaded files to your secure USB/institutional storage and delete temporary files from the shared computer's Downloads folder and Recycle Bin / Trash.
