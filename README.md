<div align="center">

<img src="docs/assets/hero-scanner.svg" width="100%" alt="PromptShield Hero Banner" />

<br />

[![Release v1.0.0](https://img.shields.io/badge/Release-v1.0.0-0EA5E9?style=flat-square&labelColor=0D1117)](https://github.com/amanpati2007/PromptShield/releases/tag/v1.0.0)
![Platform Windows x64](https://img.shields.io/badge/Platform-Windows_x64-1E293B?style=flat-square&labelColor=0D1117)
![Crypto AES-256-GCM + TOTP](https://img.shields.io/badge/Crypto-AES--256--GCM_%2B_TOTP-14B8A6?style=flat-square&labelColor=0D1117)
![Network 100% Offline](https://img.shields.io/badge/Network-100%25_Offline_(0_Requests)-10B981?style=flat-square&labelColor=0D1117)
![Stack Electron TypeScript React](https://img.shields.io/badge/Stack-Electron_%E2%80%A2_TypeScript_%E2%80%A2_React-334155?style=flat-square&labelColor=0D1117)
![Tests 25 Passing](https://img.shields.io/badge/Tests-25_Passing-10B981?style=flat-square&labelColor=0D1117)

<p>
  <a href="https://github.com/amanpati2007/PromptShield/releases/download/v1.0.0/PromptShield-Portable-1.0.0.exe"><strong>Download Portable .exe</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="https://github.com/amanpati2007/PromptShield/releases/download/v1.0.0/PromptShield-Setup-1.0.0.exe"><strong>Download Installer .exe</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#dual-mode-trust-architecture"><strong>Security Architecture</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#quick-start--verification"><strong>Build Locally</strong></a>
</p>

</div>

---

## Overview & Why PromptShield

PromptShield is a 100% offline Windows desktop security workbench that inspects AI prompts, stack traces, and configuration files locally before anything leaves your machine. It pairs deterministic regex rules (including regional Indian PII) with Shannon entropy scoring, replacing sensitive strings with reversible `[CATEGORY_N]` tags or one-way `[REDACTED]` markers and allowing instant local unmasking of AI responses. All cryptography, secret storage, and file I/O execute exclusively inside Electron's isolated main process with outbound network traffic hard-blocked.

<!-- DROP DEMO CLIP HERE
Replace this comment block with a screen recording when ready:
<p align="center">
  <img src="docs/assets/demo.gif" width="95%" alt="PromptShield Live Demo" />
</p>
-->

---

## Dual-Mode Trust Architecture

<div align="center">
  <img src="docs/assets/dual-mode-flow.svg" width="100%" alt="PromptShield Dual-Mode Trust Architecture" />
</div>

<br />

| Security Dimension | Hard Mode (Zero-Trace Burn) | Easy Mode (Encrypted Vault) |
| :--- | :--- | :--- |
| **Persistence** | Strictly volatile RAM `Map` (`0` bytes written to disk) | Encrypted `vault.enc` (`PSV1`) in Electron `userData` |
| **Vault Isolation** | Never reads, imports, or touches `vault.enc` | Re-encrypts atomically only on Reversible scans or deletes |
| **Authentication** | Immediate zero-trace session entry | Master Passcode + offline 6-digit RFC 6238 Google Authenticator TOTP |
| **Key Derivation** | N/A (ephemeral session memory) | Async PBKDF2-HMAC-SHA256 (`600,000` iterations, `16B` random salt) |
| **One-Way `[REDACTED]`** | Skips RAM token map insertion | Leaves `vault.enc` completely untouched on disk |
| **Exit / Wipe Action** | **Nuke Session** wipes all RAM maps & UI state immediately | **Lock & Exit** zeroes key/salt Buffers (`fill(0)`) & clears reveals |

---

## Process & Offline Isolation

Every untrusted UI interaction stays quarantined inside a sandboxed Chromium renderer with zero Node access and zero outbound networking, communicating strictly over a typed `contextBridge` API (`window.promptShield`):

```mermaid
flowchart LR
  R["Renderer UI (sandbox: true, connect-src 'none')"]
  P["Typed Preload Bridge (contextBridge)"]
  M["Main Process Controller"]
  N["networkGuard (Blocks HTTP/HTTPS/WS/FTP)"]
  S["Hybrid Scanner + Memory Scrubber"]
  H["Hard Mode RAM Map (0 Disk Writes)"]
  E["Easy Mode Vault (AES-256-GCM + TOTP)"]
  X["Outbound Internet / Telemetry (DENIED)"]

  R <-->|"Explicit Typed IPC Only"| P
  P <-->|"Origin-Verified Frames"| M
  M --- S
  M --- H
  M --- E
  M --- N
  N -.->|"Hard Blocked"| X
```

---

## Cryptographic Specification (`PSV1`)

<div align="center">
  <img src="docs/assets/psv1-format.svg" width="100%" alt="PromptShield PSV1 Binary Vault Layout" />
</div>

<details>
<summary><strong>Deep Dive: Key Derivation, 33-Byte AAD, Atomic Writes &amp; 2FA Throttle</strong></summary>

1. **Key Derivation (`electron/security/vaultCrypto.ts`)**: Derives a 32-byte AES-256 key from the user's Master Passcode using Node's native async `crypto.pbkdf2` (`600,000` iterations, `SHA-256`, random `16B` salt).
2. **Authenticated Encryption (`PSV1`)**: Encrypts the JSON payload (`{ version: 1, totpSecret, createdAt, updatedAt, categoryCounters, entries }`) using `aes-256-gcm` with a fresh random `12B` IV on every save, binding the entire 33-byte header (`"PSV1"` + version + salt + IV) as GCM Additional Authenticated Data (AAD).
3. **Crash-Safe Atomic Writes**: Writes encrypted bytes to `vault.enc.tmp` (mode `0o600`), calls `fileHandle.sync()`, and atomically renames over `vault.enc` with bounded retry handling on Windows `EPERM`/`EBUSY`.
4. **Offline RFC 6238 TOTP & Throttle (`electron/security/totp.ts`, `easyVault.ts`)**: Generates a 20-byte Base32 secret (`otpauth://` QR via offline `qrcode.toDataURL`) stored *inside* the encrypted payload. Verification checks `[-1, 0, +1]` 30-second steps using `crypto.timingSafeEqual`. Five consecutive failed unlock attempts trigger a 30-second cooldown with a uniform authentication error so neither factor leaks separately.
5. **Memory Hygiene & Vault Drawer**: Monotonic `categoryCounters` prevent token index reuse after entry deletions. Closing the Vault Drawer or clicking **Lock & Exit** cancels the 15-second plaintext reveal timer, clears revealed values from React state, and zeroes out derived key & salt Buffers (`fill(0)`) in main-process RAM.

</details>

---

## Hybrid Local Scanner Matrix

| Detector Group | Categories & Tags | Detection Mechanism |
| :--- | :--- | :--- |
| **Global API & Cloud Keys** | `[API_KEY_N]`, `[GITHUB_TOKEN_N]`, `[GOOGLE_KEY_N]`, `[AWS_KEY_N]` | Deterministic regex rules for `sk-...`, `ghp_...`/`github_pat_...`, `AIza...`, and `AKIA...`/`ASIA...` prefixes (`sk-demo-9f8a••••4c21` truncated previews in UI) |
| **Tokens & Key Material** | `[JWT_N]`, `[PRIVATE_KEY_N]` | Signed 3-part JWT detection + multi-line PEM private key block matching (`RSA`, `EC`, `DSA`, `OPENSSH`, `PGP`) |
| **Regional & Indian PII** | `[AADHAAR_N]`, `[PAN_N]`, `[UPI_ID_N]` | 12-digit Aadhaar detection with UUID exclusion & **Verhoeff checksum** flag, PAN format matching, and curated NPCI/bank UPI handle allowlist (`user@okaxis` caught while `root@localhost` & `vite@latest` stay unflagged) |
| **Network & Identity** | `[EMAIL_N]`, `[IPV4_N]` | Validated email & IPv4 patterns (excluding software versions like `v1.2.3.4`) |
| **Unknown Secrets** | `[HIGH_ENTROPY_SECRET_N]` | Base-2 Shannon entropy scorer (`H = -Σ p log₂ p`) with URL, filesystem path, UUID, and camelCase identifier exclusions |
| **In-Memory File Scrubber** | `.env`, `.txt`, `.json`, `.csv` | Native file picker + sandbox-safe `Uint8Array` drag-and-drop (5 MB limit, NUL-byte binary rejection, zero temp files on disk) |

---

## Quick Start & Verification

### 1. Run the Windows Desktop Release (`v1.0.0`)
Download either **[PromptShield-Portable-1.0.0.exe](https://github.com/amanpati2007/PromptShield/releases/download/v1.0.0/PromptShield-Portable-1.0.0.exe)** (zero-install) or **[PromptShield-Setup-1.0.0.exe](https://github.com/amanpati2007/PromptShield/releases/download/v1.0.0/PromptShield-Setup-1.0.0.exe)** (NSIS installer).

<details>
<summary><strong>Verify SHA-256 Checksums (PowerShell) &amp; SmartScreen Note</strong></summary>

Verify the downloaded binary in PowerShell before running:

```powershell
# Installer (.exe)
(Get-FileHash -Algorithm SHA256 .\PromptShield-Setup-1.0.0.exe).Hash.ToLower()
# Expected: 3f0c70b96a30a0198a63acba3219224a97e7defe561a9e3dc66b9147e1b58e39

# Portable (.exe)
(Get-FileHash -Algorithm SHA256 .\PromptShield-Portable-1.0.0.exe).Hash.ToLower()
# Expected: 7d0fc888715fd2e979e66680a77d2c7842e21279de4345bb4b8fc31f01e0f186
```

> **Windows SmartScreen Note:** Releases are unsigned (no commercial EV code-signing certificate). On first launch, Microsoft Defender SmartScreen may display an unrecognized app prompt—verify the SHA-256 hash above and click **More info → Run anyway**.

</details>

### 2. Local Development, Tests & Building `.exe`

```powershell
# Install dependencies (Node.js 22+ required)
npm install

# Run Electron + Vite desktop dev mode
npm run dev

# Run TypeScript checks and full Vitest suite (25 tests)
npm run typecheck
npm test

# Build standalone Windows NSIS Installer & Portable .exe into release/
npm run dist:win
```
