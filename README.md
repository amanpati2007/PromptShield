# PromptShield

**100% offline zero-trust PII & secret firewall for AI prompts and config files.**

PromptShield sits locally between your clipboard/files and cloud AI tools. It scans prompts, logs, `.env` configs, `.json`, `.csv`, and `.txt` files entirely in memory on your machine, replaces sensitive secrets and PII with deterministic reversible tags (`[API_KEY_1]`) or one-way `[REDACTED]` placeholders, scores privacy risk (`0–100`), and lets you locally unmask AI responses without a single byte leaving your computer.

---

## Why PromptShield?

Developers routinely paste stack traces, `.env` secrets, JWTs, private keys, and customer PII (emails, IPv4s, Aadhaar, PAN, UPI IDs) into LLMs. Browser extensions and cloud proxies either transmit raw payloads over the network or lack strict cryptographic isolation.

PromptShield is built as an **air-gapped Electron desktop workbench** where:
- **Zero outbound network calls** are allowed at both the Content-Security-Policy (`connect-src 'none'`) and Electron `session.defaultSession.webRequest` layers.
- **Zero Node/Crypto exposure** exists in the renderer (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, typed `preload.cjs` IPC bridge only).
- **All cryptography, scanning, secret maps, and file I/O** execute strictly inside Electron's main process.

---

## Security Architecture & Privacy Modes

At launch, the **Pre-Session Privacy Gate** requires selecting one of two isolated operating modes:

| Property | Hard Mode (Zero-Trace Burn) | Easy Mode (Encrypted Local Vault) |
| :--- | :--- | :--- |
| **Storage Footprint** | **RAM-only `Map`** (`electron/security/ramStore.ts`). Zero disk writes, zero temp files, never touches `vault.enc`. | Encrypted `vault.enc` inside Electron `userData` (`electron/security/easyVault.ts`). |
| **Encryption & KDF** | N/A (ephemeral memory only) | Async **PBKDF2-HMAC-SHA256** (600,000 iterations, random 16B salt, 32B key) + **AES-256-GCM** with fresh random 12B IV per save. |
| **2FA Authentication** | Immediate entry | **Offline RFC 6238 TOTP** (20B Base32 secret stored *inside* encrypted `vault.enc`, HMAC-SHA1, ±1 step / ±30s drift, constant-time `timingSafeEqual`). |
| **Brute-Force Throttle** | N/A | 5 consecutive failed unlock attempts trigger a **30-second cooldown**; uniform error prevents passcode vs. TOTP oracle leaks. |
| **One-Way `[REDACTED]`** | Does not store reversible tokens | Does not write or update `vault.enc` on disk. |
| **Exit / Wipe Behavior** | **Nuke Session** wipes all RAM maps, counters, and UI buffers immediately. | **Lock & Exit** zeroes derived key & salt Buffers (`fill(0)`), wipes entries from RAM, and clears timed drawer reveals. |

### `vault.enc` (`PSV1`) Binary Format

```text
+------------+--------------+-----------+-----------+----------------+--------------------+
| Magic (4B) | Version (1B) | Salt (16B)|  IV (12B) | GCM Tag (16B)  | Ciphertext (UTF-8) |
|   "PSV1"   |     0x01     |  Random   | Fresh/Save|  Auth Tag      | Encrypted Vault JSON|
+------------+--------------+-----------+-----------+----------------+--------------------+
|<----------------- 33-byte Authenticated Header (GCM AAD) --------->|
```

- **Atomic Writes**: Writes to `vault.enc.tmp` (mode `0o600`), calls `fsync()`, and atomically renames over `vault.enc` with bounded Windows `EPERM`/`EBUSY` retry protection.
- **Monotonic Token Counters**: `categoryCounters` persists inside the encrypted JSON payload so deleted token indices (e.g., `[API_KEY_2]`) are never recycled for different secrets later.
- **Timed Reveal Hygiene**: The **Vault Drawer** keeps values masked (`••••••••••••`) with truncated previews; clicking **Reveal** fetches one secret on demand via IPC with a **15-second auto-hide timer** cleared immediately on close or lock.

---

## Hybrid Local Scanner Engine

Pure TypeScript engine (`shared/scanner/`) combining deterministic regex rules, checksums, and Shannon entropy analysis:

| Category | Tag Prefix | Detection Method & Notes |
| :--- | :--- | :--- |
| **Private Key Blocks** | `[PRIVATE_KEY_N]` | Multi-line PEM headers (`RSA`, `EC`, `DSA`, `OPENSSH`, `PGP`, `ENCRYPTED`) |
| **OpenAI / Stripe Keys** | `[API_KEY_N]` | `sk-...` (`sk-proj-`, `sk-svcacct-`, `sk_live_`, `rk_live_`, etc.) |
| **GitHub Tokens** | `[GITHUB_TOKEN_N]` | `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_` |
| **Google API Keys** | `[GOOGLE_KEY_N]` | `AIza...` (39-character keys) |
| **AWS Access Keys** | `[AWS_KEY_N]` | `AKIA...`, `ASIA...`, `AROA...`, etc. |
| **JSON Web Tokens** | `[JWT_N]` | Signed 3-part `eyJ...` Bearer/JWT strings |
| **Indian Aadhaar** | `[AADHAAR_N]` | 12-digit `[2–9]...` patterns with UUID exclusion & **Verhoeff checksum** metadata |
| **Indian PAN** | `[PAN_N]` | `[A-Z]{5}[0-9]{4}[A-Z]` |
| **Indian UPI IDs** | `[UPI_ID_N]` | Restricted to curated NPCI/bank PSP handles (`@okicici`, `@ybl`, `@paytm`, `@oksbi`, etc.) so dev strings like `root@localhost` or `vite@latest` do not false-positive |
| **Emails & IPv4** | `[EMAIL_N]`, `[IPV4_N]` | Validated addresses excluding software versions (`v1.2.3.4`) |
| **Unknown Secrets** | `[HIGH_ENTROPY_SECRET_N]` | Base-2 Shannon entropy scorer (`H = -Σ p log₂ p`) with URL, path, UUID, and camelCase exclusions |

### Key Workbench Capabilities
- **Explicit Commit Hygiene**: `Scan & Mask` (`Ctrl+Enter`) commits tokens to RAM/Vault only on explicit scan—never on partial keystrokes.
- **Reversible vs. One-Way Toggle**: Switch between deterministic `[CATEGORY_N]` masking and strict one-way `[REDACTED]`.
- **Single-Pass Exact Unmasking**: Uses `/\[[A-Z0-9_]+_\d+\]/g` so `[TAG_1]` never collides with `[TAG_10]` and `$` characters in secrets restore verbatim.
- **In-Memory File Scrubber**: Scrubs `.env`, `.txt`, `.json`, and `.csv` payloads up to 5 MB via native dialog or sandbox-safe `Uint8Array` drag-and-drop with zero temporary files written to disk.

---

## Development, Testing & Windows Packaging

### Prerequisites
- **Node.js** 22+ and **npm**
- Windows 10/11 (x64) for native `.exe` builds

### Local Development & Tests

```powershell
# Install dependencies
npm install

# Run Electron + Vite hot-reload desktop dev mode
npm run dev

# Run TypeScript checks across renderer & Electron main process
npm run typecheck

# Run full Vitest suite (scanner, masking, RAM store, TOTP, vault crypto, Easy Vault)
npm test
```

### Build Windows `.exe` Installers

```powershell
# Fast unpacked Windows directory build -> release/win-unpacked/PromptShield.exe
npm run dist:dir

# Full Windows NSIS Installer + Portable .exe -> release/
npm run dist:win
```

Outputs in `release/`:
- `PromptShield-Setup-1.0.0.exe` — Interactive NSIS Windows installer (customizable directory, Desktop & Start Menu shortcuts)
- `PromptShield-Portable-1.0.0.exe` — Standalone zero-install portable executable
- `win-unpacked/PromptShield.exe` — Unpacked ASAR desktop build with custom icon & PE metadata

> [!NOTE]
> **Windows SmartScreen Notice for Unsigned Builds**
> Local and open-source `.exe` builds produced without a commercial EV code-signing certificate will trigger a Microsoft Defender SmartScreen prompt on first launch. Click **More info → Run anyway** when verifying locally, or sign the output binary with your own certificate prior to enterprise distribution.
