# ARL-Trans Checkpoint — 2026-11-24

**Status:** VPS is broken — Next.js 16 Turbopack production build hangs on the VPS. App returns 500. Fix in progress (see Step 1 below).

---

## What Was Done This Session

### 1. Inbox Audit — 50 Emails Analyzed
- Wrote `dashboard/scripts/inspect-inbox.mjs` — lists all inbox emails with attachments
- Wrote `dashboard/scripts/audit-inbox.mjs` — full audit with body text, attachment sizes, classification prediction
- Found root cause why pollers were always showing count: 0

### 2. Critical Bug Fixed — `category:primary` Filter Blocking All DOs
- All auto-forwarded DO emails land in `CATEGORY_PERSONAL`, not `CATEGORY_PRIMARY`
- Previous fix (session 13) added `category:primary` to poller queries — this silently blocked every real DO
- Fix: changed all 3 poller queries in `dashboard/lib/gmail.ts` from `category:primary` to `-category:promotions -category:social`
- Committed as `26cc139`

### 3. Inbox Contents (all UNREAD, waiting to be processed)
Real DOs sitting in test-app@clarkeysai.com inbox:
- **OOCL AMERCAREROYAL merged PDFs** — 10+ emails (each is a merged PDF with multiple containers)
  - From: `gary@arl-trans.com` (forward) AND `USACHBABI@oocllogistics.com` (original) — both arrive = potential duplicates
  - Filenames: `OOCL Logistics - Customs Delivery Order B00021884 349364 - Merged.PDF` etc.
- **USF DO** — `WHSU6480433.pdf` from Gary's forward of USF email thread
- **Page Jones DO** — `FFAU4075490, MSMU4959411.pdf` (2 containers in one PDF)
- **ACR email** with `DO_750126025371_01.pdf` + packing list PDFs

**NOT DOs (will be correctly skipped):**
- Gary's Container Report xlsx — his internal status sheet, not an Amercare water report
- Email threads with only inline images (no PDF) — reply chains from Gary/Lorene
- Gate passes, CBP forms, invoices, packing lists

### 4. VPS SSH Access Established
- Python paramiko not available; sshpass not available
- Solution: installed `ssh2` npm package in devDependencies, wrote `dashboard/vps.mjs` (gitignored — has password)
- `dashboard/upload-build.mjs` — SFTP upload script for deploying builds
- VPS credentials: `root@72.62.199.171`, password: `Bugoykini.72893`
- From `dashboard/` directory: `node vps.mjs "command1" "command2"` runs commands sequentially via SSH

### 5. VPS Build Issue — Turbopack Cross-Platform Problem
**Root cause:** Next.js 16 uses Turbopack by default for production builds. Two problems:
1. VPS Turbopack build hangs indefinitely at "Creating an optimized production build..." (never completes)
2. Local Windows Turbopack build produces Windows-specific native module hash (`better-sqlite3-90e2652d1716b047`) that doesn't exist on Linux → "Internal Server Error" when deployed

**Fixes attempted:**
- `serverExternalPackages: ['better-sqlite3']` in `next.config.ts` — didn't help (Turbopack ignores this for native addons)
- `experimental.turbopackBuild: false` in `next.config.ts` — didn't work (not a valid option)
- `TURBOPACK=0` env var — not valid on Windows; not confirmed to work
- `NEXT_TURBOPACK_USE_WORKER=0` — currently running on VPS (still hanging as of checkpoint)
- Uploaded local `.next/` via SFTP — works as workaround but produces 500 due to Windows hash

**Current state:** VPS app returns 500 (Internal Server Error). Dashboard inaccessible.

### 6. Deploy Process Change
Going forward, we build locally on Windows and upload to VPS via SFTP:
```bash
# From dashboard/ directory:
npm run build
tar -czf /tmp/nextjs-min.tar.gz --exclude='.next/cache' .next/server/ .next/static/ .next/BUILD_ID .next/*.json .next/*.js
# Then run upload-build.mjs
node upload-build.mjs
```
This works IF we can resolve the cross-platform native module issue.

### 7. package.json Fixes
- `start` script: `"next start -p 3002"` (was `"next start"` — defaulted to 3000)
- `ssh2` added to devDependencies
- Committed as `9bb39b2`

### 8. next.config.ts
Currently has:
```ts
serverExternalPackages: ['better-sqlite3'],
experimental: { turbopackBuild: false }  // ← not working, may remove
```

---

## Current State

### Git
- Last commit: `9c08976` — fix: externalize better-sqlite3 for cross-platform builds
- All changes committed and pushed

### VPS (72.62.199.171)
- PM2: arl-dashboard ❌ (500 error), arl-redact ✅, report-server ✅
- Dashboard: `http://72.62.199.171:3002` → Internal Server Error
- Build running in background: `NEXT_TURBOPACK_USE_WORKER=0 npm run build > /tmp/build4.log`

### Gmail
- VPS: test-app@clarkeysai.com tokens ✅ (copied successfully)
- Local: connected to test-app@clarkeysai.com ✅

---

## Blocking Items

| Item | Who | Status |
|------|-----|--------|
| Fix VPS build / get app serving | Mark/AI | 🔴 Active — Step 1 below |
| Load Board tab names for 11 locations | Gary | Pending |
| Duplicate test sheets | Gary | Pending |
| ops@arl-trans.com inbox | IT | Pending |

---

## Resume Prompt

Read `WF-DO-Checkpoint-2026-11-24.md` and continue.

### Step 1 — Fix VPS Build (URGENT — app is down)

**Option A: Wait for NEXT_TURBOPACK_USE_WORKER=0 build**
Check if the current VPS background build completed:
```bash
node vps.mjs "tail -10 /tmp/build4.log" "ls /opt/arl-trans/dashboard/.next/BUILD_ID 2>/dev/null && echo BUILT"
```
If BUILT → great, app should be up.

**Option B: Downgrade Next.js to avoid Turbopack for builds**
If Turbopack still hangs, downgrade to Next.js 15.2 which uses webpack for production:
```bash
# In dashboard/ locally:
npm install next@15.2.4 react@18.3.1 react-dom@18.3.1
npm run build
node upload-build.mjs  # upload the webpack-built .next/ — cross-platform compatible
```

**Option C: Try webpack env var on VPS**
```bash
node vps.mjs "pkill -f next; rm -rf /opt/arl-trans/dashboard/.next" 
# Then start build with NEXT_USE_WEBPACK=1 or similar
```

**After fix:** Restart dashboard and verify at http://72.62.199.171:3002/admin

### Step 2 — Test DO Pickup
Once dashboard is up, go to http://72.62.199.171:3002/admin → Run now on WF-DO poller.
The 10+ OOCL DOs, USF DO, Page Jones DO should appear in the DO Redaction page.
Watch for duplicate DO records (same container appearing twice — once from Gary's forward, once from OOCL original).

### Step 3 — Add Load Board Tab Keywords (waiting on Gary)
Once Gary confirms tab names for the 11 missing locations, add keyword mappings to `resolveLoadBoardTab()` in `dashboard/lib/sheets.ts`.

### Step 4 — Switch to Test Sheets (waiting on Gary)
Once Gary shares test sheet links, update `GOOGLE_SHEET_ID_LOADBOARD` and `GOOGLE_SHEET_ID_MASTER` in VPS `.env.local`.

### Step 5 — Full Live Test
Verify: poller picks up → dashboard shows → redact → approve → sheets written.

---

## SSH / VPS Management

From `dashboard/` directory (vps.mjs is gitignored, has password):
```bash
node vps.mjs "command"            # run command on VPS
node upload-build.mjs             # upload .next/ build via SFTP
```

VPS credentials: `root@72.62.199.171` / `Bugoykini.72893`

Deploy sequence (after any code change):
```bash
# Local:
npm run build
tar -czf /tmp/nextjs-min.tar.gz --exclude='.next/cache' .next/server/ .next/static/ .next/BUILD_ID .next/*.json .next/*.js
node upload-build.mjs
# VPS restart is handled automatically by upload-build.mjs
```

---

## Technical Notes for Next Session

**Why Turbopack breaks cross-platform deploy:**
Turbopack compiles native Node.js addons (like `better-sqlite3`) with a platform-specific hash in the module name. A Windows build produces `better-sqlite3-90e2652d1716b047`, Linux produces a different hash. The bundle references the Windows hash, so it fails on Linux with "Cannot find module 'better-sqlite3-90e2652d1716b047'".

**`serverExternalPackages` does NOT fix this for Turbopack** — it's a webpack-only config. Turbopack has its own native addon handling that ignores this setting.

**VPS Turbopack hangs at "Creating an optimized production build..."** — suspected cause: worker process spawning issue (hence trying `NEXT_TURBOPACK_USE_WORKER=0`). Memory is fine (5.3GB free), CPU is AMD EPYC 9354P with AVX2 support.

**Emails observed in test-app@clarkeysai.com inbox:**
- OOCL sends DOs from `USACHBABI@oocllogistics.com` as `AMERCAREROYAL, LLC. / DELIVERY ORDER / [numbers] / [MBL]`
- Gary forwards the same OOCL emails → potential duplicate DO records per container
- Lorene's reply emails (RE: AMERCAREROYAL...) arrive with no PDF → correctly skipped (no attachment)
- Gary's Container Report xlsx is his internal tracking sheet → should be rejected by WF1 classifier
