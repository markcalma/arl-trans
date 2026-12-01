# ARL-Trans Checkpoint — 2026-11-24b

**Status:** VPS is UP ✅ — dashboard live at `http://72.62.199.171:3002`. Pollers running. Ready to test.

---

## What Was Done This Session

### 1. Fixed VPS Build — Root Cause Was Turbopack

**Problem:** Next.js 16 uses Turbopack by default. Two bugs:
1. Turbopack build hangs indefinitely on the 2-core VPS (CPU contention with n8n)
2. Turbopack bakes platform-specific native module hash (`better-sqlite3-90e2652d1716b047`) into server chunks — Windows hash doesn't exist on Linux

**Fix:** Next.js 16 has a `--webpack` flag for `next build` that forces webpack. Webpack respects `serverExternalPackages: ['better-sqlite3']` and does NOT bake platform hashes. Cross-platform compatible.

**Changes committed (d368700):**
- `dashboard/package.json`: `"build": "next build --webpack"` (was `"next build"`)
- `dashboard/next.config.ts`: removed invalid `experimental.turbopackBuild: false`

### 2. Fixed Deploy Script

**Problem:** `upload-build.mjs` was uploading a pre-existing tar file (old Turbopack build). Deploy process required manually creating a tar before running the script.

**Fix:** Updated `dashboard/upload-build.mjs` to auto-create fresh tar from `.next/` before uploading. Deploy is now just:
```bash
# From dashboard/
npm run build
node upload-build.mjs
```

### 3. Architecture Audit

Reviewed all key files. Stack is correct. See full audit below.

---

## Current State

### Git
- Last commit: `d368700` — fix: use webpack for production builds (disable Turbopack)
- All changes pushed to `github.com/markcalma/arl-trans`

### VPS (72.62.199.171)
- PM2: arl-dashboard ✅ (pid 3954393, online), arl-redact ✅, report-server ✅
- Dashboard: `http://72.62.199.171:3002` → working, returns `{"ok":true}` on `/api/health`
- Pollers: running every 60s, finding and classifying emails correctly
- Build: local webpack build (Windows) → tar → SFTP upload → extract on VPS → pm2 restart

### Gmail (test-app@clarkeysai.com)
- Pollers are running and classifying emails ✅
- The old OOCL DOs from the inbox may be >7 days old (outside `newer_than:7d` window)
- **To test:** forward a real DO PDF email to test-app@clarkeysai.com → wait 60s → check WF-DO page

---

## Architecture Audit Summary

**Stack is correct. No major changes needed.**

| Area | Status |
|---|---|
| Next.js 16 + App Router + TypeScript | ✅ Right choice |
| SQLite (better-sqlite3) | ✅ Right for local single-machine use |
| Python/FastAPI sidecar (PyMuPDF) | ✅ Best PDF library, right to keep separate |
| Gmail API polling (60s) | ✅ Simpler than webhooks, no tunnel |
| Claude AI: Haiku classify + Sonnet parse | ✅ Correct model selection |
| Deduplication via INSERT OR IGNORE + Gmail ID | ✅ Robust, no duplicates |
| Sheets upsert (not append-only) | ✅ Idempotent, safe to re-run |
| Auth: httpOnly cookie, timingSafeEqual | ✅ Correct |
| Error isolation: Promise.allSettled | ✅ Correct |
| Original PDF preservation | ✅ Can always reset |

**Gaps before client handoff (priority order):**

| # | Gap | Effort | Notes |
|---|-----|--------|-------|
| 1 | No HTTPS | 2h | Needs domain name pointed at VPS. Nginx + Let's Encrypt. |
| 2 | No WF-DO re-sync button | 15min | WF1 has it. If Sheets write fails on approve, no retry. |
| 3 | No SQLite backup | 10min | Daily cron on VPS: `cp data/arl.db data/arl.db.bak` |
| 4 | Manual deploy | 1h | Could automate with GitHub Actions. Nice-to-have. |
| 5 | Orphan WF2/WF3 routes | — | Still exist in codebase, not linked. Harmless but messy. |

---

## Blocking Items

| Item | Who | Status |
|------|-----|--------|
| Test DO pickup end-to-end | Mark/AI | 🔴 Next step — Step 1 below |
| HTTPS + domain setup | Mark (needs domain) | ⏳ Pending |
| WF-DO re-sync button | AI | Ready to build |
| SQLite daily backup | AI | Ready to set up |
| Load Board tab keywords for 11 locations | Gary | Pending |
| Duplicate test sheets | Gary | Pending |
| ops@arl-trans.com inbox | IT | Pending |

---

## Resume Prompt

Read `WF-DO-Checkpoint-2026-11-24b.md` and continue.

### Step 1 — Test DO Pickup (NEXT)

1. Open `http://72.62.199.171:3002/admin` in browser, log in
2. Hit **Run now** on the WF-DO poller
3. If DOs appear → go to WF-DO page and confirm they show up with correct fields
4. If nothing appears → forward a DO PDF email to test-app@clarkeysai.com, wait 60s, check again

The old OOCL DOs from the inbox may be >7 days old (outside `newer_than:7d` window). If so, send fresh ones.

**What to watch for:**
- Duplicate containers (same OOCL container appearing twice — once from Gary forward, once from OOCL original)
- Low-confidence parses → `needs_manual_review` status (yellow badge in UI)
- Multiple containers from merged OOCL PDFs → should create one record per container

### Step 2 — Fix Architecture Gaps (after test passes)

**WF-DO re-sync button (AI task, 15min):**
- Add `/api/wfdo-resync/[id]` route (copy of wf1-resync pattern)
- Add "Re-sync to Sheets" button to WF-DO sent items in `WFDOList.tsx`

**SQLite daily backup (AI task, 10min):**
- Add cron to VPS: `0 2 * * * cp /opt/arl-trans/dashboard/data/arl.db /opt/arl-trans/dashboard/data/arl.db.$(date +\%Y\%m\%d) && find /opt/arl-trans/dashboard/data -name 'arl.db.*' -mtime +7 -delete`

**HTTPS (needs domain name from Mark):**
- Point a subdomain (e.g. `dashboard.arl-trans.com`) at `72.62.199.171`
- AI sets up Nginx + Let's Encrypt on VPS

### Step 3 — Add Load Board Tab Keywords (waiting on Gary)

Once Gary confirms tab names for missing locations, add keyword mappings to `resolveLoadBoardTab()` in `dashboard/lib/sheets.ts`.

### Step 4 — Switch to Test Sheets (waiting on Gary)

Once Gary shares test sheet links, update `GOOGLE_SHEET_ID_LOADBOARD` and `GOOGLE_SHEET_ID_MASTER` in VPS `.env.local`.

### Step 5 — Full Live Test

Verify: poller picks up → dashboard shows → redact → approve → sheets written.

---

## SSH / VPS Management

From `dashboard/` directory (vps.mjs is gitignored, has password):
```bash
node vps.mjs "command"            # run command on VPS
node upload-build.mjs             # build tar from .next/ + upload + restart
```

VPS credentials: `root@72.62.199.171` / `Bugoykini.72893`

Deploy sequence (after any code change):
```bash
# Local (from dashboard/):
npm run build
node upload-build.mjs
# upload-build.mjs auto-creates the tar and restarts PM2
```

PM2 quick commands:
```bash
node vps.mjs "pm2 list"
node vps.mjs "pm2 logs arl-dashboard --lines 30 --nostream"
node vps.mjs "pm2 restart arl-dashboard"
```

---

## Technical Notes

**Why --webpack fixed the cross-platform problem:**
- Turbopack compiles native Node.js addons (better-sqlite3) with a platform-specific hash in the module name. Windows: `better-sqlite3-90e2652d1716b047`, Linux: different hash. The bundle references the Windows hash → fails on Linux.
- Webpack respects `serverExternalPackages: ['better-sqlite3']` → leaves better-sqlite3 as a plain `require('better-sqlite3')` call. At runtime on VPS, Node resolves it from `/opt/arl-trans/dashboard/node_modules/better-sqlite3` (compiled for Linux). No hash issues.
- `--webpack` is a valid flag in Next.js 16 (`next build --webpack`).

**Why VPS build was hanging:**
- VPS only has 2 CPU cores. n8n was using ~87% CPU. Turbopack build competed for the remaining CPU and stalled indefinitely.
- Even after freeing CPU, Turbopack kept hanging. Webpack completed locally in 36 seconds.

**Why old Turbopack tar was uploaded first:**
- `upload-build.mjs` reads from a fixed temp path. The tar at that path was from a previous session's Turbopack build.
- Fixed: script now auto-creates the tar from the current `.next/` before uploading.

**Gmail 7-day window:**
- Both pollers query `newer_than:7d`. Emails older than 7 days are ignored.
- Old test inbox emails from previous sessions may be outside this window.
- For testing: send fresh DO emails to test-app@clarkeysai.com.
