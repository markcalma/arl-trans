# ARL-Trans — Claude Session Context

This file gives any new Claude session everything it needs to pick up and continue work without re-explaining the project.

---

## What This Is

ARL-Trans is a container/trucking logistics operations tool. It automates the intake, redaction, and dispatch of delivery orders (DOs) and keeps Google Sheets up to date.

The project is a **local Windows application** — it runs on one machine, not deployed to a server.

---

## Repo Structure

```
arl-trans/
├── dashboard/      Next.js 16 + TypeScript — the operations dashboard
├── redact/         Python FastAPI + PyMuPDF — PDF rendering and redaction
├── docs/           Workflow specs and meeting notes
├── CLAUDE.md       This file
└── README.md
```

---

## How to Start

```bash
# From dashboard/
npm run dev
```

This starts both the Next.js dashboard (port 3002) and the Python redact service (port 8000) via `concurrently`.

The first time, run the Google OAuth setup first:

```bash
cd dashboard
npx ts-node scripts/google-auth.ts
```

---

## Tech Stack

| Layer | Tech | Notes |
|---|---|---|
| Dashboard | Next.js 16, TypeScript, Tailwind 4 | App Router, local only |
| PDF processing | Python FastAPI + PyMuPDF | `redact/`, port 8000 |
| Email in/out | Gmail API (`googleapis`) | OAuth tokens in `dashboard/google-tokens.json` (gitignored) |
| Google Sheets | Google Sheets API (`googleapis`) | Same OAuth credentials |
| DO parsing | Anthropic Claude Vision | `ANTHROPIC_API_KEY` in env |
| Local DB | SQLite (`better-sqlite3`) | `dashboard/data/arl.db` (gitignored) |
| Dev runner | `concurrently` | One `npm run dev` starts everything |

**No n8n. No Cloudflare tunnel. No inbound webhooks from external services.** The dashboard is always the initiator.

---

## Workflows

### WF-DO — Delivery Order Redaction (Phase 1, active)

**Flow:**
1. Gmail poller (runs in background, every 60s) detects new DO email
2. Downloads PDF or Excel attachment
3. Claude Vision parses fields (container #, consignee, cargo, etc.)
4. Stored in SQLite, appears in dashboard
5. Lorene opens DO in dashboard, draws redaction boxes on canvas
6. Python service applies vector redactions
7. Lorene approves → Gmail API sends redacted PDF to carrier → Google Sheets updated

**Key files:**
- `dashboard/lib/poller.ts` — Gmail polling orchestrator
- `dashboard/lib/gmail.ts` — Gmail API: read inbox, send email
- `dashboard/lib/sheets.ts` — Google Sheets: append to Load Board + Master Container List
- `dashboard/lib/claude.ts` — Claude Vision: parse DO fields from PDF/Excel
- `dashboard/lib/db.ts` — SQLite: WF-DO CRUD
- `dashboard/components/WFDORedactEditor.tsx` — canvas-based redaction UI
- `dashboard/app/api/wfdo-approve/[id]/route.ts` — approval: sends email + updates Sheets

### WF1 — Water Report (Phase 2, done)

Amercare sends an email with an `.xlsm` Excel attachment (subject: "ACR Truck Dispatch Report"). Gary reviews it in the dashboard and approves → rows written to both Load Board and Master Container List.

**Flow:**
1. Gmail poller (every 60s) detects water report emails via Claude Haiku classifier
2. Excel attachment parsed by `lib/wf1-parser.ts` (range A5:AE1000; key cols: G=container#, A=destination, B=ETA, D=free days, X=SSL, AB=terminal, J=size, K=BL, L=PO)
3. Stored in SQLite (`water_report_batches` table), appears in dashboard at `/`
4. Gary reviews batch → "Approve → Sheets" button → writes each container to Load Board (tab by destination) + Master Container List
5. No email sending in Phase 2 — Sheets only

**Key files:**
- `dashboard/lib/wf1-parser.ts` — Excel + plain text email parsing
- `dashboard/lib/claude.ts` — `classifyEmailAsWaterReport()` (Claude Haiku)
- `dashboard/lib/gmail.ts` — `pollWaterReportEmails()`
- `dashboard/lib/poller.ts` — `runWF1Poll()` starts alongside WF-DO poller
- `dashboard/lib/db.ts` — `water_report_batches` table, CRUD
- `dashboard/lib/sheets.ts` — `appendWF1ContainerToLoadBoard()` + `appendWF1ContainerToMasterList()`
- `dashboard/components/WF1BatchList.tsx` — Gary's review UI (filter, expand, approve, reject)
- `dashboard/app/api/wf1-approve/[id]/route.ts` — writes all containers to both Sheets
- `dashboard/app/api/wf1-reject/[id]/route.ts` — marks batch rejected
- `dashboard/app/api/wf1-batches/route.ts` — list all batches
- `dashboard/app/page.tsx` — WF1 dashboard page (server component)

### WF2 / WF3 — Dispatch + Invoice (Phase 3, not started)

Depends on PortPro API integration. Design in `docs/workflow-guide.html`.

---

## Google Sheets

There is an existing Google Sheet used in production. Two relevant tabs:
- **Load Board** — one row per container/DO dispatched
- **Master Container List** — master record of all containers

Column mapping is in `dashboard/lib/sheets.ts`. Inspect the sheet before modifying this file.

---

## Environment Variables

See `dashboard/.env.local`. Required keys:

```
DASHBOARD_PASSWORD=          # Login password for the dashboard
WEBHOOK_SECRET=              # Shared secret for API routes (keep for now)
ANTHROPIC_API_KEY=           # Claude API key
GOOGLE_CLIENT_ID=            # Google Cloud OAuth client ID
GOOGLE_CLIENT_SECRET=        # Google Cloud OAuth client secret
GOOGLE_SHEET_ID=             # The ID from the existing Google Sheet URL
DO_SENDER_EMAILS=            # Comma-separated sender emails for DO filter (e.g. lorene@amercare.com,ops@taggart.com)
REDACT_SERVICE_URL=http://localhost:8000
```

OAuth tokens are stored in `dashboard/google-tokens.json` (gitignored, generated by `scripts/google-auth.ts`).

---

## Current Status

| Area | Status |
|---|---|
| Monorepo structure | Done |
| WF-DO UI components | Done |
| SQLite layer (lib/db.ts) | Done |
| Gmail polling | Done |
| Google Sheets integration | Done — column order needs verification against real sheet |
| Claude Vision parser | Done |
| WF-DO approval flow (send + Sheets) | Done |
| WF-DO approve/re-redact UI buttons | Done |
| TypeScript — 0 errors | Done |
| ESLint — 0 errors, 0 warnings | Done |
| Next.js build — clean | Done |
| Python packages (fastapi, uvicorn, pymupdf) | Done — installed globally |
| Google Cloud OAuth setup | Done — google-tokens.json generated |
| Google Sheet column order verification | Done — sheets.ts fully rewritten against real sheets |
| AI email classification (classifyEmailAsDO) | Done — Claude Haiku classifies before PDF parsing |
| Railway deployment | Pending |
| WF1 — Water Report | Live tested (session 5) — 356 containers parsed, batch appeared in dashboard ✅ |
| WF2 / WF3 | Removed from nav — not started, waiting on PortPro |

---

## Key Decisions

- **No n8n** — all automation is direct API calls from the dashboard. Simpler, no tunnel needed.
- **SQLite** — local persistence, single file, no server. Replaces flat JSON files.
- **Gmail polling** — dashboard pulls from Gmail every 60s via `instrumentation.ts`. No inbound webhooks.
- **Monorepo** — dashboard + redact service in one repo for easier session handoff and single start command.
- **Python for PDF** — PyMuPDF is the best PDF library; kept as a sidecar service on port 8000.
- **AI email classification** — Claude Haiku classifies every unread email with attachment before downloading PDF. No sender whitelist needed. `DO_SENDER_EMAILS` env var is unused.
- **WF1 filename-first classification** — `pollWaterReportEmails()` checks attachment filenames against `/ACR.*Truck.*Dispatch/i` and `/AMERCARE/i` before calling Claude. Known filenames skip the AI call entirely.
- **WF1 dual Excel format** — `parseWaterReportExcel()` auto-detects two formats: (A) AMERCARE per-location xlsx (header row 1, container col D) and (B) ACR Truck Dispatch Report xlsm from `podium@oocllogistics.com` (header row 5, container col G). Detection checks `row[0][3]` vs `row[4][6]` for "Container".
- **WF1 upsert (in progress)** — `appendWF1ContainerToLoadBoard/MasterList` being replaced with `upsertWF1ContainersToLoadBoard/MasterList` — reads container# column once per tab, updates existing rows, appends new ones. Not yet wired to approve route.
- **Two separate Google Sheet IDs** — `GOOGLE_SHEET_ID_MASTER` (Master Container List) and `GOOGLE_SHEET_ID_LOADBOARD` (Load Board). Load Board tab is routed by delivery location (NY/NJ, Exton/PA, Vacaville, Ontario Amer, etc.).
- **WF2/WF3 removed from nav** — PortPro not ready. Routes/pages still exist but not linked.
- **WF1 Sheets batch writes** — `upsertWF1ContainersToLoadBoard/MasterList` uses `batchUpdate` (all updates) + single `append` (all new rows) per tab. Reduces 356 individual API calls to ~3 per tab. ~5 seconds vs ~4 minutes.
- **WF1 Re-sync button** — approved batches have a "Re-sync to Sheets" button that re-runs the upsert without requiring pending_review status. Used for recovery from partial writes. Route: `app/api/wf1-resync/[id]/route.ts`.
- **WF1 approve result banner** — after approve/resync, shows per-tab breakdown: tab name, added count, updated count. Stored in `lastResult` client state, persists across router.refresh().

---

## Session Handoff

At the end of each session, update this section:

**Last worked on:** 2026-10-23 (session 11)

**What was done (session 1):** Full Phase 1 rebuild — monorepo created at `C:\Users\28mar\OneDrive\Dev\greg-clarke-arlv2`, GitHub repo at `github.com/markcalma/arl-trans`. All new libs created (db.ts, gmail.ts, sheets.ts, claude.ts, poller.ts). wfdo-approve now sends via Gmail API + writes to Sheets. SQLite replaces flat JSON files. Poller starts on server boot via instrumentation.ts.

**What was done (session 2):**
- Fixed 4 TypeScript errors: stale `pending_review` status in WFDOPendingQueue, Gmail SDK null type mismatch in gmail.ts, removed invalid `instrumentationHook` from next.config.ts, installed missing `dotenv` package for google-auth.ts
- Fixed `wfdo-re-redact` route — was still calling dead n8n webhook; now resets DO status to `pending_redaction` in SQLite
- Added **Approve & Send** button, **Re-redact** button, and **Carrier Email** field to `WFDOPendingQueue` (these were missing — workflow couldn't complete without them)
- ESLint: fixed `require()` in test file, unused params, ternary-as-statement, img element warning
- Installed Python packages: `fastapi`, `uvicorn`, `python-multipart` (were missing)
- TypeScript: 0 errors | ESLint: 0 errors 0 warnings | Next.js build: clean | Python syntax: clean

**What was done (session 3):**
- AI email classification: added `classifyEmailAsDO()` to `lib/claude.ts` using Claude Haiku — replaces sender whitelist
- `lib/gmail.ts`: removed `DO_SENDER_EMAILS` filter, added `extractBodyText()`, calls classifier before downloading attachments. Non-DO emails skipped (not marked read), tracked in memory via `skippedGmailIds`
- `lib/sheets.ts`: completely rewritten — two separate sheet IDs, location-based Load Board tab routing (7 tabs), `LT M-DD-YY` format for column K, correct column mappings for both sheets
- `.env.local`: filled in all credentials. `GOOGLE_SHEET_ID` replaced with `GOOGLE_SHEET_ID_MASTER` + `GOOGLE_SHEET_ID_LOADBOARD`
- `lib/gmail.ts`: added `https://www.googleapis.com/auth/spreadsheets` scope (was missing)
- `package.json`: installed `tsx`, replaced `ts-node` auth script with `tsx` (ts-node incompatible with Next.js tsconfig)
- Google Cloud OAuth: created project `arl-trans`, enabled Gmail + Sheets APIs, created Desktop OAuth client, ran auth script — `google-tokens.json` generated
- `NavBar.tsx`: removed WF2 and WF3 links — only WF1 and WF-DO shown
- App running: `npm run dev` → dashboard port 3002, Python service port 8000

**What was done (session 4):**
- Scanned old n8n project at `C:\Users\28mar\OneDrive\Dev\greg-clarke` to understand WF1 structure
- Installed `xlsx` (SheetJS) package for Excel parsing
- `lib/types.ts`: added `WF1Container` and `WF1Batch` types
- `lib/db.ts`: added `water_report_batches` table + full CRUD (`insertWF1Batch`, `updateWF1BatchStatus`, `getWF1Batch`, `getPendingWF1Batches`, `getAllWF1Batches`, `wf1GmailIdExists`)
- `lib/wf1-parser.ts`: NEW — `parseWaterReportExcel()` (SheetJS, range A5:AE1000) + `parseWaterReportText()` (plain text/HTML work order format)
- `lib/claude.ts`: added `classifyEmailAsWaterReport()` using Claude Haiku
- `lib/gmail.ts`: added `pollWaterReportEmails()` — separate from WF-DO poll, marks read after storage
- `lib/poller.ts`: added `runWF1Poll()` — starts alongside WF-DO poller via same `startPoller()` call
- `lib/sheets.ts`: added CARSON, STOCKTON, OAKLAND tabs to `resolveLoadBoardTab()`; added `appendWF1ContainerToLoadBoard()` and `appendWF1ContainerToMasterList()`
- `app/api/wf1-batches/route.ts`: NEW — lists all batches
- `app/api/wf1-approve/[id]/route.ts`: NEW — writes containers to both sheets, marks approved
- `app/api/wf1-reject/[id]/route.ts`: NEW — marks rejected
- `app/page.tsx`: replaced old n8n-era WF1 page with new server component + `WF1BatchList` client component
- `components/WF1BatchList.tsx`: NEW — filter tabs, expand containers table, Approve → Sheets, Reject
- TypeScript: 0 errors | ESLint: 0 errors 0 warnings | Next.js build: clean

**Phase structure:**
- Phase 1 — WF-DO Pipeline ✅ DONE
- Phase 2 — WF1 Water Report ✅ DONE
- Phase 3 — Railway Deployment 🔜 NEXT
- Phase 4 — WF2/WF3 PortPro Integration (waiting on API access)

**What was done (session 5):**
- Inspected real Amercare sample emails in `amercare-sample-emails/` — discovered TWO Excel formats
- `lib/wf1-parser.ts`: Rewrote `parseWaterReportExcel()` to auto-detect and handle both formats:
  - Format A: AMERCARE per-location xlsx (EXTON/CARSEN/STOCKTON) — header row 1, container at col D (index 3), free days col C, PO col E, BL col F, terminal col H
  - Format B: ACR Truck Dispatch Report xlsm from `podium@oocllogistics.com` — header row 5, container col G (index 6), free days col D, BL col K, PO col L, SSL col X, terminal col AB
  - Detection: `row[0][3] === 'Container'` → Format A; `row[4][6] === 'Container'` → Format B
- `lib/claude.ts`: Added workspace ID header support (`ANTHROPIC_WORKSPACE_ID` env var) for personal API keys
- `lib/gmail.ts`: Added `extractFilenamesFromPayload()` + filename-first classification in `pollWaterReportEmails()` — skips Claude call when filename matches `/ACR.*Truck.*Dispatch/i` or `/AMERCARE/i`
- **Live test passed**: Sent ACR xlsm to Gmail → 356 containers parsed → batch appeared in dashboard ✅
- `lib/sheets.ts`: Added `upsertWF1ContainersToLoadBoard()` and `upsertWF1ContainersToMasterList()` — reads container# column once per tab, updates existing rows, appends new ones.

**What was done (session 6):**
- `app/api/wf1-approve/[id]/route.ts`: Updated to call `upsertWF1ContainersToLoadBoard/MasterList` in parallel (Promise.allSettled). Response now returns `{ loadBoard: { written, updated, tabs }, masterList: { written, updated, tabs } }`
- `lib/sheets.ts`: Rewrote upsert functions to use batch API calls — all updates in one `batchUpdate`, all appends in one `append` per tab. Reduces 356 individual API calls to ~3 per tab. Added `UpsertResult` type with per-tab breakdown (`tabs: Record<string, { written, updated }>`).
- `app/api/wf1-resync/[id]/route.ts`: NEW — re-runs upsert on any batch regardless of status. Used for recovery from partial writes.
- `components/WF1BatchList.tsx`: Added `lastResult` state showing per-tab breakdown after approve/resync (green banner with Load Board tabs + Master List). Fixed `data.containersWritten` bug (was undefined). Added **Re-sync to Sheets** button on approved batches.
- **Live test passed**: Approve → 356 containers written to STOCKTON (187), Exton/PA (162), CARSON (7) + Master List (356). ✅
- **Re-sync tested multiple times**: each run caught missed rows from partial earlier writes. Final state: 0 added / 356 updated across all tabs — fully idempotent. ✅
- TypeScript: 0 errors

**What was done (session 8 — Railway deployment, in progress):**
- `dashboard/railway.toml`: Switched builder to DOCKERFILE
- `dashboard/Dockerfile`: Created — node:20-slim, apt build tools, npm ci, rebuild better-sqlite3 from source, npm run build, uses `${PORT:-3000}` for Railway PORT injection
- `dashboard/.dockerignore`: Added — excludes node_modules, .next, data, .env.local (was causing Windows binaries to overwrite Linux build → segfault)
- `dashboard/nixpacks.toml`: Added nodejs_20 + build tools (kept for reference but not used now)
- `dashboard/app/api/health/route.ts`: Health check endpoint
- `gmail.ts`: TOKENS_PATH moved to data/google-tokens.json; GOOGLE_TOKENS_JSON env var seed
- Committed and pushed sessions 2-7 to GitHub (were all local)
- Railway: arl-trans service deployed, volume arl-trans-volume mounted at /app/data, env vars set, domain arl-trans-production.up.railway.app → port 8080
- Root cause found: `/api/health` was in the auth middleware (`proxy.ts`) and redirected to `/login` — Railway health check got a redirect, never marked service healthy, proxy returned 502
- Fix: added `/api/health` to PUBLIC routes in `proxy.ts` — pushed as commit `0fbdce1`
- google-tokens.json refreshed locally (access_token updated) — means local OAuth is working fine
- Awaiting Railway build of `0fbdce1` to confirm fix. If still failing after this build, next step: check Railway deploy logs for health check response or try the Console tab: `node -e "require('http').get('http://localhost:8080/api/health', r => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>console.log(d)) })"` — should return `{"ok":true}` not `/login`

**What was done (session 7):**
- `dashboard/railway.toml`: NEW — nixpacks build, `npm run start`, health check at `/api/health`, restart on failure
- `redact/railway.toml`: NEW — nixpacks build, `uvicorn main:app --host 0.0.0.0 --port $PORT`, health check at `/health`
- `dashboard/app/api/health/route.ts`: NEW — returns `{ok: true}` for Railway health checks
- `dashboard/lib/gmail.ts`: Changed `TOKENS_PATH` from `google-tokens.json` → `data/google-tokens.json` (same persistent volume as SQLite). Added `GOOGLE_TOKENS_JSON` env var seed — on startup if file missing, writes from env var (Railway first-run flow).
- `dashboard/.env.local.example`: Added `GOOGLE_TOKENS_JSON=` (Railway-only)
- Moved local `google-tokens.json` → `dashboard/data/google-tokens.json` (already gitignored under `dashboard/data/`)
- TypeScript: 0 errors | Next.js build: clean

**What was done (session 8):**
- Fixed 3 bugs discovered during end-to-end testing:
  - `lib/poller.ts`: Both `runDoPoll()` and `runWF1Poll()` were checking old `google-tokens.json` path (cwd root) instead of new `data/google-tokens.json` — poller silently bailed every 60s without checking Gmail
  - `lib/sheets.ts`: `TOKENS_PATH` was pointing to old `google-tokens.json` (cwd root) instead of `data/google-tokens.json`
  - `lib/gmail.ts`: `exchangeCode()` didn't `mkdirSync('data/', {recursive:true})` before writing token file — would fail if `data/` didn't exist
- **WF-DO end-to-end test passed** (container BMOU5679827):
  - `GET /api/wfdo-render-page` → PDF rendered as 1224×1584 PNG via Python/PyMuPDF ✅
  - `POST /api/wfdo-manual-redact` → boxes applied, PDF overwritten in place ✅
  - `POST /api/wfdo-approve` → Gmail send (to test address) + Load Board append + Master List append, status → 'sent' ✅
  - `POST /api/wfdo-re-redact` → correctly rejects 'sent' orders (409); resets 'pending_redaction' orders ✅
- TypeScript: 0 errors (confirmed before and after fixes)

**What was done (session 9):**
- **WF-DO dashboard full rebuild** (`components/WFDOList.tsx`):
  - Collapsed rows with sub-status badge ("Awaiting redaction" / "Ready to send" / "Sent")
  - Click to expand → 3-stage progression: 1·Redact → 2·Review → 3·Send
  - Stage 1: `WFDORedactEditor` canvas only
  - Stage 2: PDF preview + editable fields + "Next: Prepare to Send →" button
  - Stage 3: email draft, Copy Subject/Body, Download PDF, Re-redact, "Mark as Sent" button
  - "Mark as Sent" replaces "Approve & Send" — no Gmail send, Sheets write only
- **Deleted** `WFDOPendingQueue.tsx` and `WFDOSentTable.tsx`
- **Updated** `app/api/wfdo-approve/[id]/route.ts` — removed Gmail send, kept Sheets writes
- **Reset to original PDF** — poller now saves `{id}.original.pdf` alongside `{id}.pdf`. "Reset to original PDF" link in editor copies it back. New route: `app/api/wfdo-reset-pdf/[id]/route.ts`
- **ARL-Trans logo stamp** — `components/WFDOLogoStamper.tsx`: click to place fixed square logo on PDF canvas. New Python endpoint `redact/main.py /stamp-logo`. New route: `app/api/wfdo-stamp-logo/[id]/route.ts`. Logo at `dashboard/public/arltrans-no-bg.png`
- **WFDORedactEditor** — added `onApplied`/`onReset` callbacks, reset button, "Place ARL-Trans logo →" toggle
- **Sheets upsert for WF-DO** — `appendToLoadBoard` and `appendToMasterList` now upsert:
  - If container # already exists in sheet → partial update of WF-DO-owned columns only (leaves WF1 columns SSL/size/vessel/free days untouched)
  - If new → append full row with WF1 columns left blank
  - Fixed bug: was incorrectly writing `nvoName` to SSL column (Load Board col B) and Carrier column (Master List col J)
- **`dashboard/scripts/seed-do.ts`** — new script for inserting test DOs into SQLite (`npx tsx scripts/seed-do.ts`)
- **E2E test passed**: BMOU5679827 — canvas redaction → Apply → logo stamp → Review fields → Mark as Sent → moved to Sent tab ✅
- TypeScript: 0 errors

**Key decisions (session 9):**
- **Manual send** — Lorene sends DO email herself from her own Gmail; dashboard only tracks "Mark as Sent" + writes to Sheets
- **Upsert not append** — WF-DO and WF1 each own specific columns in the same row per container. Partial update prevents overwriting each other's data.
- **Logo stamp is click-to-place** — fixed square (200×200 image pixels = 100×100 PDF points). Click anywhere on PDF canvas to position.

**What was done (session 10):**
- **Railway deployment abandoned** — better-sqlite3 segfault on first boot (WAL pragma on fresh DB), recurring crash loop, Railway outage blocked final fix. Switched to Hostinger VPS instead.
- **`proxy.ts` mystery solved** — Next.js 16 recognises `proxy.ts` as middleware (shows as "Proxy (Middleware)" in build output). Auth is working correctly.
- **Code fixes pushed (commit b630210):**
  - `lib/db.ts`: wrapped `pragma('journal_mode = WAL')` in try/catch — WAL init segfaults on fresh SQLite DBs in some Linux containers
  - `instrumentation.ts`: moved `GOOGLE_TOKENS_JSON` seeding to server boot (before poller starts), fixing chicken-and-egg where poller bailed because tokens file didn't exist yet
- **Hostinger VPS deployment — LIVE at `http://72.62.199.171:3002`:**
  - Ubuntu 24.04, Node 22.23.3, Python 3.12.3
  - Upgraded Node 20 → 22 (better-sqlite3 v13 + googleapis require Node ≥ 22)
  - Python venv at `/opt/redact-venv` with fastapi, uvicorn, pymupdf, python-multipart
  - Repo cloned to `/opt/arl-trans/`
  - `.env.local` and `google-tokens.json` deployed to server
  - Both services managed by PM2, configured to auto-start on reboot
  - No Nginx yet — accessible directly via IP:port

**Key decisions (session 10):**
- **Hostinger over Railway** — VPS is better fit: no native module compilation issues, two services on localhost, SQLite as a plain file, full SSH access, no extra cost (VPS already paid for n8n)
- **No Nginx yet** — team testing on IP:port first; add subdomain + HTTPS once confirmed working
- **Railway kept as fallback** — commit b630210 (WAL fix + tokens seeding) is pushed and will deploy when Railway builds resume

**What was done (session 11):**
- **Gmail multi-account plan saved to memory** — `ops@arl-trans.com` shared inbox approach, forwarding from team members, re-run OAuth when ready
- **Analysed all sample emails** from `greg-clarke/projects/greg materials/files 9-2-2026` and `eml files 10-5-2026` — found 3 gaps in the automation
- **Gap 1 fixed** (`lib/poller.ts`): multi-xlsx WF1 emails (e.g. "HERE YOU GO" with 3 xlsx files) now create one batch per xlsx instead of only the first
- **Gap 2 fixed** (`lib/claude.ts`, `lib/poller.ts`): multi-container merged PDFs now create one DO record per container — new `parseAllDOsFromPdf()` returns array, poller loops through results
- **Gap 3 fixed** (`lib/excel-do-parser.ts` NEW, `lib/poller.ts`, `components/WFDOList.tsx`): USF Excel DOs (xlsx-only, no PDF) now parsed and stored. UI opens directly at Review stage, no redact canvas, no Download PDF button
- **Packing list classifier fix** (`lib/claude.ts`): tightened `classifyEmailAsDO` prompt — packing lists, invoices, receipts now correctly rejected
- **PAC file filter** (`lib/poller.ts`): PDF attachments with " PAC" in filename skipped — prevents packing list PDFs from being ingested as DOs. xlsx takes priority when email has both xlsx + PAC pdf (USF format)
- **Live tests completed (session 11):**
  - Test 1: `ONEU5574796 325663.pdf` → ingested ✅, full redact/stamp/approve flow ✅
  - Test 2: `DO BSIU3095542.pdf` → ingested ✅
  - Test 3: `9343522I PAC.pdf` (packing list) → correctly rejected after fix ✅
  - Test 4: `Fwd_ HLXU1327279 _ ST2030960.eml` → ingested, PDF canvas rendered ✅
  - Tests 5-10 in progress at checkpoint
- **WF1 classifier false positive bug found and fixed** (`lib/claude.ts`, `lib/gmail.ts`): WF1 poller was misclassifying DO emails (AMERCAREROYAL subjects) as water reports, marking them as read, causing WF-DO poller to miss them. Fix: tightened WF1 classifier prompt to explicitly reject DOs; only mark email as read when Excel content found (false positives added to skipped set instead)
- Tests completed: Test 1 ✅ Test 2 ✅ Test 3 ✅ Test 4 ✅ Test 5 ✅
- Tests pending: Test 6 (multi-container merged PDF — 5 containers), Test 7 (USF Excel DO), Tests 8-10 (WF1)

**What was done (session 12):**
- **Completed all 10 live tests** (Tests 6-10 finished):
  - Test 6: Merged PDF → 5 DO records (EMCU8808369, GAOU7282735, TXGU5776680, EGSU9846470, CAAU5879967) ✅
  - Test 7: USF Excel DO (WHSU5554784) → opens at Review stage, no redact canvas ✅
  - Test 8: ACR xlsm → 356 containers to Sheets ✅
  - Test 9: HERE YOU GO (3 xlsx) → 2 batches (EXTON 68, CARSEN 6; STOCKTON empty) ✅
  - Test 10: Second ACR report → 360 containers to Sheets ✅
- **Bug fix**: multi-DO merged PDFs — each DO now gets its own PDF copy so redactions are independent. Previously all DOs shared one file (sharedId), now each gets `randomUUID()` + own copy.
- **Bug fix**: `wfdo-render-page`, `wfdo-manual-redact`, `wfdo-pdf` routes — now look up `pdfPath` from DB (`getDOOrder(safeId)`) instead of constructing `data/pdfs/{id}.pdf`. Fixes 404 for DOs 2-5 in merged PDFs.
- **Gmail filter**: added `newer_than:7d` to both poller queries (`is:unread has:attachment newer_than:7d` and `is:unread newer_than:7d`). Prevents old unread emails filling the 50-slot limit and blocking new emails.
- **Gmail maxResults**: increased from 20 → 50 in both pollers.
- **Gmail debug logs**: added poll count log + silent-skip ID log for diagnostics.
- **Root cause found (xlsm testing)**: Gmail strips `.xlsm` macro-enabled files when sent Gmail-to-Gmail. In production, xlsm from `podium@oocllogistics.com` arrives from external server — not stripped. Testing workaround: save xlsm → xlsx (File → Save As in Excel), attach xlsx to new email.
- **Deployed to VPS**: `git push` + manual deploy on `72.62.199.171` (`git pull && npm install && npm run build && pm2 restart all`). All 3 PM2 processes online.
- **Note**: `/opt/deploy-arl.sh` does not exist on VPS — deploy manually with the 4 commands above.

- **Test files consolidated**: all 10 test email files copied and labeled to `C:\Users\28mar\OneDrive\Dev\greg-clarke\projects\greg materials\email for sample testing\` (Test5/NYKU5121534 source file not identified)

**What was done (session 13):**
- **Canva diagram created**: `diagram.html` at repo root — full process flow diagram (Steps 1-6, orange/green split, forwarding explanation). Open in browser to view/screenshot.
- **Screen recording script written**: full narration script with [SHOW]/[SAY] cues, email timing (send DO at T=0:00, send water report at T=2:30), all 6 diagram steps integrated.
- **Blue row highlighting built** (`lib/sheets.ts`): new rows appended to any Sheet tab (WF1 Load Board, WF1 Master List, WF-DO Load Board, WF-DO Master List) are automatically highlighted blue. Updated rows (existing containers) left as-is so Jose's green marks are preserved.
- **Gmail `category:primary` filter added** (`lib/gmail.ts`): both pollers now query `category:primary` so promotions/social/updates emails don't fill the 50-slot limit and block real DO/water report emails.
- **arl-redact PM2 fix**: old PM2 config was running uvicorn as Node.js. Fixed by creating `/opt/arl-trans/redact/start.sh` shell wrapper. PM2 now runs bash script instead.
- **Port 8000 conflict fixed**: orphan uvicorn process was holding port 8000. Fixed with `fuser -k 8000/tcp && pm2 restart arl-redact`.
- **All changes committed and pushed**: commit `03ef764`.

**Key decisions (session 13):**
- **No carriers in diagram** — Step 1 correctly shows Freight Forwarders/NVOs (AMERCAREROYAL, USF) sending DOs, not carriers. Carriers receive the redacted DO from ARL-Trans.
- **Blue highlighting = new rows only** — updated rows are left as-is so Dispatch's green marks survive re-syncs.
- **Demo email order**: send DO email BEFORE recording starts, send water report at T=2:30 mid-recording while doing redaction flow. Do NOT open emails in Gmail after sending — opening marks them as read and the poller won't find them.
- **Video demo files**: DO = `Test1 - ONEU5574796 325663.pdf`, Water Report = `Test8 - ACR_Truck_Dispatch_Report_ARL20260806.xlsm` saved as xlsx first (Gmail strips xlsm Gmail-to-Gmail).

**VPS deploy command** (run from `/opt/arl-trans`):
```bash
cd /opt/arl-trans && git pull && cd dashboard && npm run build && pm2 restart arl-dashboard
```

**arl-redact start command** (if it crashes again):
```bash
fuser -k 8000/tcp
pm2 restart arl-redact
```

**What was done (session 14 — 2026-11-26, Team Three + MCL fix):**
- **Team demo call findings** (Gary Englade, Lorene, Greg Clarke): Water report feeds Load Board ONLY (not MCL); Team Three daily schedule emails are separate from ACR water report; single work orders (Page & Jones, Taggart) don't go on Load Board; MCL only updated when DO arrives
- **`lib/types.ts`**: Added `'team3'` to `sourceFormat` union in `WF1Batch`
- **`lib/wf1-parser.ts`**: Added `parseTeamThreeSchedule(body, subject)` — container-number-anchored parser (ISO 6346 `^[A-Z]{4}\d{7}$`); extracts ETA from line before container, PO from 3 lines before, SSL by scanning up to 6 lines after for 2–5 uppercase code; destination from subject (EXTON/STOCKTON); freeDays hardcoded to 10 (Gary confirmed all Team Three = 10 days)
- **`lib/gmail.ts`**: Removed 1000-char truncation from `extractBodyText` (Team Three bodies need full content). Added `pollTeamThreeEmails()` — detects by subject `/updated schedule/i` + `/(stockton|exton)/i`, fetches plain text body, marks read, skips non-matches via `markGmailSkipped`
- **`lib/db.ts`**: Extended `markGmailSkipped`/`isGmailSkipped` workflow union to include `'team3'`
- **`lib/poller.ts`**: Added `runTeamThreePoll()` — polls Team Three emails, parses with `parseTeamThreeSchedule`, stores as `sourceFormat: 'team3'` batches; wired into `startPoller()` with its own `setInterval`
- **`app/api/wf1-approve/[id]/route.ts`**: Team Three batches skip MCL write (Load Board only). WF1 Amercare/ACR batches continue writing to both sheets.
- **`app/api/wf1-resync/[id]/route.ts`**: Same MCL skip for team3 sourceFormat
- TypeScript: 0 errors | Next.js build: clean

**Key decisions (session 14):**
- **Team Three → Load Board only** — MCL is only updated when the actual DO arrives via WF-DO. Team Three schedule is an advance notice, not the source of truth for MCL.
- **10 days free for all Team Three** — Gary confirmed all Team Three loads use 10 days, hardcoded in parser.
- **Subject-line destination routing** — "Stockton Updated Schedule" → STOCKTON tab, "Exton Updated Schedule" → EXTON tab.
- **Container-anchored parsing** — Email records are 11 fields but senders sometimes omit trailing blank lines. Anchoring on ISO 6346 container # lines is more robust than strict 11-line chunking.

**Parallel test plan (Nov 28, 2026):**
- Gary sends Saturday water report by 12pm Central
- Mark and Greg compare Stockton/Exton Load Board tabs line-by-line against Gary's manual version
- Also run DO flow to verify MCL updates correctly

**What was done (session 15 — 2026-11-29 to 2026-12-01):**
- **Deployed session 14 to VPS** via `upload-build.mjs` (build locally, SFTP upload). VPS has 94% CPU steal time — always build locally and upload, never build on VPS directly.
- **Greg's Nov 29 email** (recap of Gary call): Water report → Load Board only (confirmed). New columns needed: carrier (SSL full name), vessel, container size. Gate fee: Amercare = "pay gate fee", Team Three = none. Destination: use column A of water report; "New York" = Exton. BL = house BL; FW-BL = steamship line BL (Greg's transcript said "SW-BL" — file says "FW-BL"). Blue highlighting: new or changed rows = blue, unchanged rows lose blue on next sync.
- **Analysed Gary's two Excel files** (`materials/gary excel nov 28/`): These are Gary's MANUAL cross-check reference — NOT a new email input format. The app still reads raw Amercare/ACR emails as before. Gary built his Excel from the same water report to compare against what the app writes to the Load Board.
- **Load Board column layout confirmed** from Google Sheet screenshots (STOCKTON tab):
  - A: free days (b) | B: SSL | C: VESSEL | D: CONTAINER SIZE | E: Container # | F: HOUSE BOL
  - G: Load # (Truckman) | H: REF # | I: DATE D.O. RECEIVED | J: ETA | K: Delivery Location
  - L: TERMINAL | M: MSC Chassis | N: EXAM or COMMENTS | O: LFD | P: Out-gate Date | ...
  - Y: COMMENTS (gate fee: "$55 gate fee paid" for Amercare rows, blank for Team Three)
  - AA: CONTAINER # (dup) | AB: Delivery Location (dup) | AC: Ocean BOL # (FW-BL) | AD: TERMINAL (dup)
- **Gaps identified** — what the app currently writes vs what Gary's sheet has:
  - Format A (simple AMERCARE xlsx): extracts container/ETA/freeDays/PO/BL/terminal. Missing: carrier name, vessel, SSL BL (col 6 "SSL BL" exists but not extracted), LFD (not in format)
  - Format B (ACR xlsm): extracts most fields. Missing: vessel (exists in file, not extracted), LFD (exists, not extracted), ocean BOL/FW-BL (exists, not extracted)
  - Load Board upsert writes A–L only. Missing writes: O (LFD), Y (gate fee comment), AC (Ocean BOL #)
- **NOT coded yet** — waiting for next session. Need to check raw ACR xlsm column positions for vessel, LFD, FW-BL before writing code.

**Key decisions (session 15):**
- **Build locally, upload via `node upload-build.mjs`** — VPS CPU steal makes on-server builds take 25+ min; local build takes 35s. This is now the standard deploy method.
- **Gary's Excel = cross-check only** — not a new input. App continues reading raw Amercare/ACR emails.
- **Gate fee** = "$55 gate fee paid" in column Y (COMMENTS). All Amercare rows, never Team Three.
- **FW-BL** (not SW-BL) = column AC "Ocean BOL #" on the Load Board.
- **LFD** = column O on the Load Board. Not currently written.

**Next session — what to code:**
1. Check raw ACR xlsm test file (in `C:\Users\28mar\OneDrive\Dev\greg-clarke\projects\greg materials\email for sample testing\`) for vessel, LFD, and FW-BL column positions
2. Add `vessel`, `fwBl`, `lfd` fields to `WF1Container` type in `lib/types.ts`
3. Update `parseAcrXlsm()` in `lib/wf1-parser.ts` to extract vessel, LFD, FW-BL
4. Update `parseAmercareXlsx()` to extract SSL BL (col 6) as `fwBl`
5. Update `upsertWF1ContainersToLoadBoard()` in `lib/sheets.ts` to write col O (LFD), col Y (gate fee), col AC (Ocean BOL #)
6. Add gate fee logic: sourceFormat 'excel'/'text' → "$55 gate fee paid", 'team3' → blank
7. Build locally and deploy: `node upload-build.mjs` from `dashboard/`

**What was done (session 16 — 2026-12-01):**
- **Greg's question** (via Mark): "Is what Gary did new scope or just an advance? Can Claude review his sheet against ours?"
- **Answered**: Gary's Excel is the parallel cross-check reference (not new scope). We can compare programmatically.
- **New fields implemented** (`lib/types.ts`, `lib/wf1-parser.ts`, `lib/sheets.ts`):
  - ACR xlsm: `vessel` (col 12 "Trunk Vessel"), `fwBl` (col 25 "FW-BL"), `lfd` (computed: ETA + freeDays), `gateFee` = "$55 gate fee paid"
  - AMERCARE xlsx: `fwBl` (col 6 "SSL BL"), `lfd` computed, `gateFee` = "$55 gate fee paid"
  - Team Three: blank vessel/fwBl/gateFee, lfd computed
  - Load Board upsert extended: now writes col C (VESSEL), O (LFD), Y (gate fee), AC (FW-BL / Ocean BOL #). Update path uses separate ranges for non-contiguous new columns (skipping M/N ops columns).
- **Built and deployed** (commit `4089c96`) via `upload-build.mjs`.
- **compare-gary.mjs written** (`dashboard/scripts/compare-gary.mjs`): reads Gary's two Excel files + pulls Load Board via Google Sheets API, compares container-by-container on freeDays/carrier/vessel/ETA/terminal/LFD/FW-BL.
- **Comparison ran** — found critical blocker: app can READ the Load Board but cannot WRITE (403 "The caller does not have permission"). Root cause: **test-app@clarkeysai.com only has VIEW access on the production Load Board spreadsheet** (`1u061ygyw8iUnle_zthnuKy9wRaAbb-RJIzxrnTleKl8`). Previous session tests that "passed" were writing to a different test sheet. The VPS token issue was a red herring — same 403 happens locally.
- **Comparison results without fix** (stale data, Nov 28 batch not in sheet):
  - Exton: 12/150 Gary containers found in Load Board (138 missing), all with blank vessel/carrier (pre-fix rows)
  - Stockton: 1/259 found (258 missing)
  - ETA mismatches on matched rows = same container appears in multiple water reports with updated ETAs

**What was done (session 17 — 2026-12-01):**
- **OAuth token expired** — re-authed via web UI (Admin → Re-connect Gmail → test-app@clarkeysai.com). Token saved to `data/google-tokens.json` locally and uploaded to VPS via ssh2/SFTP.
- **Google account clarification**: app uses `test-app@clarkeysai.com` (not 28markcalma@gmail.com as incorrectly noted in session 16).
- **Write access unblocked**: Greg gave `test-app@clarkeysai.com` Editor access on both production sheets. Verified LOADBOARD WRITE OK + MASTER WRITE OK locally and VPS.
- **8 batches resynced to Sheets** (all previously blocked by 403):
  - Nov 24 excel 503, Nov 25 excel 503, Nov 26 excel 511, Nov 28 excel 516, Nov 29 excel 516, Nov 30 excel 538, Nov 30 team3 96, Nov 30 team3 50
  - Total: ~3,200+ containers written across STOCKTON + Exton/PA tabs on Load Board, and Master List
- **compare-gary.mjs ran** — full results:
  - 0 containers missing from app (all 150 Exton + 259 Stockton present) ✅
  - Terminal 21% mismatch: app stored full address "APM - 5080 McLester St…", Gary has "APM" → FIXED (see below)
  - Vessel 100% blank: historical batches parsed before vessel code deployed today → re-parse needed
  - FW-BL 22-24% blank: same — historical batches
  - ETA differs: app has more current Nov 29/30 data; Gary's reference was Nov 28 — not a bug
  - Carrier 18% (Hapag Lloyd shown as "Kuehne & Nagel"): ACR file has NVO in SSL column — source data issue
- **Terminal fix deployed** (commit `63e1035`):
  - `parseAmercareXlsx`: `str(row[7]).split(' - ')[0].trim()`
  - `parseAcrXlsm`: `str(row[27]).split(' - ')[0].trim()`
  - Patched all 8 batch JSON records in VPS DB directly
  - Re-resynced all 8 batches → all rows updated with short terminal codes
  - Built and uploaded via `upload-build.mjs`
- **Token upload procedure**: `node --input-type=module` script using ssh2 `sftp.fastPut('data/google-tokens.json', '/opt/arl-trans/dashboard/data/google-tokens.json')` — or via scp: `scp dashboard/data/google-tokens.json root@72.62.199.171:/opt/arl-trans/dashboard/data/google-tokens.json`

- **vessel/FW-BL backfill completed**: `scripts/reparse-vessel-fwbl.mjs` written and run on VPS. Re-fetches Gmail xlsm by gmail_id, re-parses with format detection, updates DB containers JSON, re-syncs. All 6 Nov 24–30 ACR batches backfilled with vessel + FW-BL.
- **Terminal truncation attempted and reverted**: stripped " - address" suffix → broke Stockton (Gary's Stockton uses full addresses; Gary's Exton abbreviation was his own convention). Reverted both parser and DB. Full addresses kept everywhere.
- **compare-gary.mjs updated**: terminal excluded (Gary abbreviates inconsistently — not meaningful).
- **Final comparison results** (commit `9065a14`):
  - Stockton: 231/259 (89%) perfect ✅ — 28 ETA diffs (schedule changes Nov28→Nov30), 2 vessel diffs, 0 FW-BL diffs, 0 missing
  - Exton: 1/150 — 149 ETA diffs (all -1 day: Nov30 report moved NJ ETAs back 1 day, app is more current), 27 carrier diffs (ACR xlsm has NVO "Kuehne & Nagel" not ocean carrier "Hapag Lloyd"), 0 FW-BL diffs, 0 missing
  - **All remaining differences are expected** — app has more current data than Gary's Nov 28 reference, or carrier is source data issue in ACR file

**Compare-gary.mjs usage:**
```
cd dashboard && node scripts/compare-gary.mjs
```
Gary's Excel files must be at: `C:\Users\28mar\OneDrive\Dev\greg-clarke\projects\greg materials\gary excel nov 28\`

**What was done (session 18 — 2026-12-01):**
- **Carrier BL prefix lookup built** (`lib/wf1-parser.ts`): `BL_PREFIX_TO_CARRIER` map (25 carriers). `inferCarrierFromBl()` checks first 4 chars of fwBl, overrides ACR xlsm Carrier column (which sometimes has NVO instead of ocean carrier). Fixes the 27 Exton containers showing "Kuehne & Nagel" instead of "Hapag Lloyd". Deployed commit `2199a17`.
- **VPS stability fixes**:
  - 2GB swap added to VPS (`fallocate -l 2G /swapfile`) — prevents OOM crashes on large batch syncs
  - Sheets `batchUpdate` chunked at 200 ranges per call (`lib/sheets.ts`) — was sending 1300+ ranges at once for 532-container batches, spiking memory. Deployed commit `a9fbe5b`.
- **Race condition fix** (`lib/resync-lock.ts`, approve + resync routes): per-batch in-process lock prevents two concurrent syncs from both appending the same containers as new rows. Returns 409 if same batch is already syncing. Deployed commit `8f3e226`.
- **Sheet restore incident**: `clear-sheets.mjs` script wiped ALL Load Board tabs (including manually-managed ones like MARK GARY) and the MCL. Lessons learned:
  - MCL must NEVER be cleared by a script — only DOs can restore it
  - Load Board manually-managed tabs (MARK GARY, etc.) can't be restored by resyncing
  - Restored MCL via Google Sheets version history
  - Restored Load Board from Excel export at `materials/load board tab export 12-1-2026/Copy of Amercare _ ARL Load Board.xlsx` using a one-off import script
  - `clear-sheets.mjs` deleted from codebase (commit `241c50c`) — too destructive
- **Data sources clarified**:
  - Water Report (ACR/Amercare) → Load Board ONLY
  - Team Three schedule → Load Board ONLY
  - Delivery Orders → MCL ONLY
  - Same container appears in all three sources over time
- **Dashboard plan created** (next session work):
  - New home page dashboard replacing current water report list
  - LFD Alert Panel: color-coded buckets (expired/today/3-5 days/safe)
  - Pending Actions Panel: water reports awaiting approval, DOs awaiting redaction
  - This Week's Arrivals: containers by ETA date
  - Location Summary: container counts per Load Board tab
  - UI/UX improvements: bigger text/buttons, plain English labels, persistent success messages, confirmation dialogs
  - Data from SQLite only (fast, no Sheets API on page load)
  - Water Report list moves to `/water-report`, nav updated

**Key decisions (session 18):**
- **MCL = never clear** — can only be restored from version history or by reprocessing DOs
- **Load Board tabs = some manually managed** — MARK GARY and others have data the app doesn't write; never wipe without version history backup
- **Standard deploy**: build locally (`npm run build`) → `node upload-build.mjs` from `dashboard/`
- **VPS SSH via ssh2**: `cd dashboard && node -e "const {Client}=require('ssh2'); ..."` — sshpass not available on Windows

**What was done (session 19 — 2026-12-01):**
- **Dashboard built** (`app/page.tsx` rewritten):
  - LFD donut chart (Recharts `PieChart`) — total containers in center, ring segments red/orange/yellow/green
  - Urgent container list below chart — expired + today/tomorrow containers listed by name and LFD date
  - Location horizontal bar chart (`BarChart` layout="vertical") — containers per destination with count labels
  - Action Needed banners with lucide-react icons — yellow/blue/green for water reports/DOs/ready-to-send
  - This Week's Arrivals table — containers by ETA date grouped by day
  - `AutoRefresh` every 30s, all data from SQLite (no Sheets API on page load)
- **Water Reports moved to `/water-report`** — same WF1BatchList, new URL
- **Recharts installed** (`npm install recharts`)
- **New components**: `LFDDonutChart.tsx`, `LocationBarChart.tsx` (both `'use client'`)
- **`getDashboardData()`** added to `lib/db.ts` — deduplicates containers by container# (latest batch wins), buckets by LFD, computes weekly arrivals and location summary
- **Sidebar updated** (`components/layout/Sidebar.tsx`):
  - Nav: Dashboard (/) + Water Reports (/water-report) + DO Redaction (/wf-do)
  - Gmail disconnected → prominent red banner in sidebar with **one-click "Reconnect Gmail →" button** (calls `/api/auth/gmail/connect` directly, no need to visit /admin)
  - Gmail connected → shows email address at bottom
  - `isActive()` helper handles `/` vs startsWith for sub-routes
- **NavBar.tsx** updated but not used — layout uses Sidebar. NavBar can be deleted if desired.

**Key decisions (session 19):**
- **No MCL dashboard** — not enough data yet, DO Redaction page already shows the pipeline. Revisit in 4–6 weeks when team is using app daily.
- **Dashboard reads Load Board data only** (water_report_batches) for LFD/arrivals/location. DOs shown as action counts only. By design — Load Board is planning view, MCL is record-keeping.
- **OAuth re-auth is one click** — Reconnect Gmail button is in the sidebar, always visible. Admin page at `/admin` still exists for poller diagnostics.

**Standard deploy:**
```bash
cd dashboard && npm run build && node upload-build.mjs
```

**VPS SSH (from dashboard/node_modules):**
```js
cd dashboard && node -e "const {Client}=require('ssh2'); c=new Client(); c.on('ready',()=>c.exec('COMMAND',(e,s)=>{s.on('data',d=>process.stdout.write(d));s.stderr.on('data',d=>process.stderr.write(d));s.on('close',()=>c.end())})).connect({host:'72.62.199.171',port:22,username:'root',password:'Bugoykini.72893'})"
```

**What was done (session 20 — 2026-12-03):**
- **Domain registered**: `arltransops.com` on Namecheap ($12.28/yr). DNS A record → 72.62.199.171.
- **Nginx + SSL deployed**: Certbot (Let's Encrypt) cert for `arltransops.com`. Auto-renews, expires 2027-03-03. n8n Docker containers (Traefik + n8n) stopped and removed — they were holding port 80.
- **App now live at `https://arltransops.com`** — replaces `http://72.62.199.171:3002`
- **OAuth published**: Google Cloud Console → Audience → Published App. Refresh tokens no longer expire every 7 days.
- **New Web OAuth client created**: old Desktop client replaced with Web application client type (required for redirect URI registration). Registered redirect URIs: `https://arltransops.com/api/auth/gmail/callback` + `http://localhost:3002/api/auth/gmail/callback`.
- **`OAUTH_REDIRECT_URI` set on VPS**: `https://arltransops.com/api/auth/gmail/callback` — anyone can reconnect Gmail directly from the production URL.
- **`.env.local` fixed on VPS**: file was corrupted (had shell script content). Rewritten cleanly via SFTP.
- **New Anthropic API key deployed**: `sk-ant-usr-1YNNz6L...` — old key had insufficient credits.
- **All pollers confirmed working**: WF-DO ✅ (1 email processed), WF1 ✅, ETA Updates ✅.

**Key decisions (session 20):**
- **arltransops.com (not subdomain)** — Greg confirmed domain is for the app, not company website.
- **Desktop OAuth client → Web client** — Desktop client type doesn't support redirect URIs. Web client required for `https://arltransops.com` callback.
- **n8n removed** — no longer used on this VPS. Traefik + n8n Docker containers permanently stopped.
- **Write .env.local via SFTP** — `sed -i` and `echo` over SSH corrupt the file. Always use `sftp.createWriteStream()` from Node ssh2 to write VPS env files.

**Google Cloud OAuth (current state — DONE):**
- Project: `arl-trans`
- OAuth consent screen: Published (not Testing)
- Web client name: `Web client 1`
- Client ID: `457752279754-ms84pkgq10usp5dqn3opeho79jeh9igs.apps.googleusercontent.com`
- Redirect URIs: `https://arltransops.com/api/auth/gmail/callback`, `http://localhost:3002/api/auth/gmail/callback`
- Gmail account: `test-app@clarkeysai.com`

**Other pending (lower priority):**
- ops@arl-trans.com shared Gmail inbox when IT confirms
- Truckman load number integration (Gary's ask from Nov 26 meeting)
- WF2/WF3 when PortPro API access arrives
- Share `https://arltransops.com` with Gary and Lorene for dashboard testing

**What was done (session 21 — 2026-12-04, presentation prep + dashboard polish):**
- **Dashboard full UI/UX overhaul** for Gary/Lorene presentation (old-school users, minimal/clear):
  - `components/WeeklyArrivalsTable.tsx` NEW — collapsible client component. Each day group is collapsed by default, click to expand. Shows "Today — Thursday, Dec 4" / "Tomorrow" labels. "Expand all / Collapse all" button.
  - `app/page.tsx` rewritten — 3 stat cards (Active Containers, Arriving Today, Past Due/Due Today), color-coded red/green/blue. Removed "Actions Needed" card and entire Action Needed banners section. Header shows today's date. Wider layout (max-w-6xl).
  - `components/LFDDonutChart.tsx` updated — each bucket row (Past Due, Today or Tomorrow, 3-5 Days, 6+ Days) is now **clickable**. Clicking expands inline to show all containers in that bucket with scrollable list (max-h-72). Removed separate "Needs immediate attention" section. Removed 8-container cap.
  - All changes built and deployed via `upload-build.mjs`.
- **Google Sheets audited live**: pulled VPS token locally, read both sheets via API.
  - Load Board: 10 tabs — Exton/PA (1924 rows), STOCKTON (1339), VACAVILLE (1289), OAKLAND (1290), Ontario Amer (1317), NEW NY/NJ LANES (409), CARSON (136), New Ontario (1020), LOLO COMPLETE (501), MARK GARY (1000 — manually managed).
  - MCL: 14 tabs — "Original" is main (6890 rows). Cols 25-26 have Spanish headers ("Última ejecución") = Google Apps Script automation Greg's team runs. Never touch those columns.
  - Column layout confirmed A–AD for Load Board tabs.
- **Gary's Nov 28 Excel files analysed** (`materials/gary excel nov 28/`):
  - EXTON file: 150 containers. Column order **identical** to Load Board (A=Free Days, B=Carrier, C=Vessel, D=Size, E=Container#, F=BL, J=ETA, L=Terminal, O=LFD, Y=gate fee, AC=FW-BL). Gary uses this as his daily working copy.
  - STOCKTON file: 326 containers, simpler 9-column format (his raw cross-check extract, not full Load Board layout).
  - **FW-BL confirmed** (Greg's email transcript said "SW-BL" — Gary's actual file says "FW-BL". App is correct.)
  - ETAs in Gary's file are Excel serial numbers (e.g. 46355 = Nov 30, 2026) — normal for files exported from Google Sheets.
- **Water reports presentation walkthrough prepared** — demo flow, likely questions, what to have ready.
- **Upsert logic confirmed**: no duplicates. `readColumnIndex` reads col E (Load Board) or col B (MCL) into a map, updates existing rows, appends only new ones. Race condition protected by `lib/resync-lock.ts` (409 if same batch syncing concurrently).
- **Test8 batch**: user decided to Reject it — it's a test entry from Oct 27, stale data, labeled "Test8" which looks unprofessional.

**Key gap identified (session 21) — not yet coded:**
- **Blue highlight on ETA-changed rows**: Greg's email says "Blue = ETA changed OR new container. On next update, blue comes off unchanged rows." Currently app only highlights NEW rows blue. Updated rows (ETA change) are silently updated with no color change. Gary won't see which containers had their ETA revised.
- **Fix plan**: in `upsertWF1ContainersToLoadBoard`, when a container's ETA in the new batch differs from what's in the sheet → highlight that row blue too.

**Standard deploy:**
```bash
cd dashboard && npm run build && node upload-build.mjs
```

**Token sync (if local token expires):**
```js
// Pull VPS token to local
cd dashboard && node -e "const {Client}=require('ssh2');const fs=require('fs');const c=new Client();c.on('ready',()=>c.sftp((e,sftp)=>sftp.readFile('/opt/arl-trans/dashboard/data/google-tokens.json','utf8',(e2,d)=>{fs.writeFileSync('data/google-tokens.json',d);console.log('done');c.end()}))).connect({host:'72.62.199.171',port:22,username:'root',password:'Bugoykini.72893'})"
```

**What was done (session 22 — 2026-12-04, comparison audit + blue ETA fix):**
- **Blue highlight on ETA-changed rows implemented** (`dashboard/lib/sheets.ts`):
  - Added `readColumnByRow()` — reads col J (ETA) keyed by 1-based row number, runs in parallel with col E read via `Promise.all`
  - Added `highlightSpecificRowsBlue()` — highlights non-contiguous rows in one `batchUpdate` call
  - In `upsertWF1ContainersToLoadBoard`: compares `container.eta` against sheet ETA per row; ETA-changed rows queued in `etaChangedRows[]` and highlighted blue after data batchUpdate
  - Deployed as commit `4a4989c`
- **compare-gary.mjs ran** — full comparison against Nov 28 Gary Excel files:
  - Exton: 98 matched with diffs, 52 missing, 1825 extra in app
  - Stockton: 153 matched with diffs, 106 missing, 1180 extra in app
  - **100% carrier blank, 100% vessel blank** for all matched rows in BOTH tabs
  - **ETA corruption in Stockton**: many rows show `+046351-12-31` format instead of real dates
- **Root cause investigation** (SSH into VPS, DB queries):
  - VPS DB has CORRECT data: `SSL:"Evergreen"`, `vessel:"COSCO ENGLAND"`, `ETA:"2026-11-26"` for containers like EGHU8436992
  - Google Sheet has wrong data: blank carrier, blank vessel, `+046351-12-31` ETA
  - **No "undefined" strings in DB** — fix-undefined-fields script confirmed 0 issues
  - **No ACR/Team3 container overlap** — 0 containers in common, Team3 not overwriting ACR
  - **freeDays=10 in Sheet for EGHU8436992** but DB has 14 — indicates row in Sheet was last written by something with freeDays=10
  - **Best theory**: STOCKTON tab has DUPLICATE rows for some containers — the comparison (and upsert `readColumnIndex`) hits the first occurrence (manual/old row with blank carrier), not the app-written row. This would explain all three anomalies: blank carrier, blank vessel, corrupted ETA, wrong free days.

**Key decisions (session 22):**
- **Don't approve pending batches yet** — need to verify/fix sheet state first
- **Prioritize deduplication check** — verify if containers appear multiple times in STOCKTON/Exton tabs

**VPS batch list (as of 2026-12-04):**
- Oct 24 excel approved (360 containers)
- Oct 26 excel pending_review (356 — Test8, reject this)
- Nov 24-30 excel approved (503-538 each)
- Dec 1 excel approved (532)
- Nov 30 team3 approved (50 Exton + 96 Stockton)
- Dec 1 team3 approved (46 Exton)
- Dec 2 team3 pending_review: Exton 12/2 (57), Exton 12/2 fwd (57), Stockton 12/2 (108), Stockton 12/2 fwd (108)
- Dec 3 team3 pending_review: Exton 12/3 (56), Stockton 12/3 (107)

**What was done (session 23 — 2026-12-04, blank carrier/vessel fix + approve crash fixes):**
- **Root cause found**: Team3 batches (no carrier/vessel data) were syncing AFTER ACR batches and writing blank values to carrier/vessel columns, overwriting ACR's good data. The upsert wrote the full A:L range including blanks.
- **Fix deployed** (commit `5f90b29`, `dashboard/lib/sheets.ts`): Changed `upsertWF1ContainersToLoadBoard` update path to skip blank values per cell — only write non-empty values. Team3 never blanks out ACR's carrier/vessel again.
- **5 STOCKTON duplicate rows confirmed** (WHSU5740428, WHSU5206562, WHSU5637554, WHSU5976898, WHSU6506780). Exton/PA has 0 duplicates. Minor issue, not root cause.
- **8 ACR batches resynced** via `scripts/resync-all-approved.mjs` with 12s/20s delays between tabs/batches (quota limit hit on first attempt without delays). All succeeded.
- **compare-gary.mjs results after fix**: Exton 0 missing, carrier now populated (18% mismatch = Kuehne&Nagel vs Hapag Lloyd pre-existing source data issue), vessel 1% mismatch; Stockton 0 missing, 0 carrier mismatch, vessel 2% mismatch. All remaining diffs are expected.
- **Sheets are now clean and accurate** — the copy sheets used for testing have correct carrier/vessel data.
- **Approve crash investigated** — UI was showing "This page couldn't load" on every approve. Multiple fixes attempted:
  - Nginx `proxy_read_timeout` increased from 90s → 300s (`/etc/nginx/sites-available/arltransops`)
  - Approve route made non-blocking (commit `bf98795`): marks batch approved in DB immediately, Sheets write happens in background Promise. Responds in <1s.
  - try/catch added to WF1BatchList approve fetch (commit `bf98795`)
  - `router.refresh()` replaced with `window.location.reload()` (commit `127e274`)
  - **Still crashing** — suspect the app is restarting (PM2 shows 13 restarts) due to unhandled error or VPS temporarily overloaded during background Sheets write
- **Dec 12/2 batches all approved** (both originals + forwards). Still pending: Stockton 12/3, Exton 12/3.
- **Performance issue noted**: delay when navigating site / clicking sidebar panels — not yet investigated.

**Current batch status (as of session 23 end):**
- Oct 26 excel: **pending_review** (Test8 — reject this)
- All other excel batches: approved
- Dec 12/2 team3 (4 batches): approved
- Dec 12/3 team3: Stockton 12/3 (107), Exton 12/3 (56) — **still pending_review**

**Next session — what to investigate:**
1. **Why "This page couldn't load" on approve** — check if PM2 restart count increases when approve is clicked; add `.catch()` to background Promise in approve route; check for unhandled rejections in poller that could be crashing the process
2. **Why site navigation is slow** — check if background Sheets writes or Gmail poller are consuming resources; check VPS memory/CPU during normal use
3. After fixing crash: **approve Stockton 12/3 and Exton 12/3**
4. **Reject Test8 batch** (Oct 26, `bfdcd859`)
5. STOCKTON has 5 duplicate rows — minor cleanup when convenient

**SSH run script on VPS pattern:**
```js
// Upload script to VPS then run it
const {Client} = require('ssh2');
const fs = require('fs');
const c = new Client();
c.on('ready', () => {
  c.sftp((err, sftp) => {
    const content = fs.readFileSync('scripts/your-script.mjs');
    const ws = sftp.createWriteStream('/opt/arl-trans/dashboard/scripts/your-script.mjs');
    ws.on('close', () => {
      c.exec('cd /opt/arl-trans/dashboard && node --input-type=module < scripts/your-script.mjs', (e, s) => {
        s.on('data', d => process.stdout.write(d));
        s.stderr.on('data', d => process.stderr.write(d));
        s.on('close', () => c.end());
      });
    });
    ws.end(content);
  });
}).connect({host:'72.62.199.171',port:22,username:'root',password:'Bugoykini.72893'});
```

**What was done (session 24 — 2026-12-04, stability fixes + rebuild plan + Phase 0 & 1 complete):**

**Stability fixes (critical — deployed):**
- **Root cause of crashes found**: All 4 Gmail pollers were using `newer_than:90d` — scanning 90 days of email every 60s, hitting quota (403) and spiking CPU to 50%+. Fixed to `newer_than:7d` for normal polling (force scan from admin keeps 90d).
- **Poller staggering**: All 4 pollers now start 15s apart (was simultaneous) to avoid quota spikes.
- Both fixes deployed via `upload-build.mjs`. VPS CPU dropped from 50.9% → 11.6% immediately.

**Dashboard fixes (deployed):**
- **Location normalization**: `normalizeLocation()` added to `lib/db.ts`. "Stockton, California" + "STOCKTON" now merge into "Stockton: 633". "Exton, Pennsylvania" + "EXTON" merge into "Exton / PA: 428".
- **Date fix**: New `components/ClientDate.tsx` — renders date in browser timezone, not VPS UTC.
- **lfdUnknown bucket**: Containers with no LFD (no ETA or freeDays) now show as "No deadline set" (gray) in donut chart. `Active Containers` count now includes ALL containers, not just those with LFD.

**Google Sheets audit (ran compare script):**
- 0 containers in DB missing from Sheet — app writing correctly ✅
- Sheet has 855 Stockton + 1,574 Exton extra rows = historical manual entries pre-app (expected)
- Full row counts: STOCKTON 1,497 | Exton/PA 2,002 | VACAVILLE 643 | Ontario Amer 1,316 | CARSON 81 | OAKLAND 57

**Rebuild plan written** (`docs/rebuild/REBUILD-PLAN.md` — committed `ca8d041`):
- 5 phases, parallel execution graph
- Phases 0 (Data Quality), 1 (Worker Separation), 4 (Real-time UI) can start simultaneously
- Phases 2 (Sheets Queue) and 3 (Gmail Push) start after Phase 1 is on VPS

**Phase 0 — Data Quality: COMPLETE (by parallel session)**
- `lfdUnknown` bucket in `lib/db.ts` — containers without LFD sorted here
- `LFDDonutChart.tsx` updated — accepts `unknown` / `unknownContainers` props, gray segment
- `app/page.tsx` updated — uses `lfdUnknown`, removed subtitle text
- `components/ClientDate.tsx` — NEW client-side date component

**Phase 1 — Worker Separation: COMPLETE (by parallel session, NOT YET DEPLOYED)**
- `worker/` directory created at repo root (sibling to `dashboard/`)
  - `index.ts` — entry point, starts all 4 pollers with 15s stagger
  - `poller-do.ts`, `poller-wf1.ts`, `poller-eta.ts`, `poller-t3.ts` — moved from dashboard
  - `package.json` — uses `tsx` from `dashboard/node_modules` (cwd trick)
  - `tsconfig.json`
- `dashboard/instrumentation.ts` — `startPoller()` removed. Dashboard no longer starts background work.
- `dashboard/lib/poller.ts` — now on-demand only (used by `/api/poll-now/*` admin routes)
- `ecosystem.config.js` at repo root — defines all 3 PM2 processes:
  - `arl-dashboard`: `next start` from `./dashboard`, port 3002
  - `arl-worker`: `tsx --env-file=.env.local ../worker/index.ts` from `./dashboard` (uses dashboard cwd so lib paths resolve correctly)
  - `arl-redact`: `./start.sh` from `./redact`

**NOT YET DONE:**
- Phase 1 not deployed to VPS — need to `upload-build.mjs` + upload worker files + `pm2 start ecosystem.config.js --only arl-worker`
- Phase 2 (Sheets Write Queue) — waiting for Phase 1 on VPS
- Phase 3 (Gmail Push Notifications) — waiting for Phase 1 on VPS
- Phase 4 (Real-time UI / SSE) — independent, not started yet
- Approve Stockton 12/3 (107) and Exton 12/3 (56) — still pending_review
- Reject Test8 batch (Oct 26, `bfdcd859`) — still pending

**Next session — how to continue:**
1. Say "continue" — read this checkpoint
2. Deploy Phase 0 + Phase 1:
   a. `cd dashboard && npm run build && node upload-build.mjs` (deploys dashboard, restarts arl-dashboard)
   b. Upload `worker/` files to VPS via SFTP to `/opt/arl-trans/worker/`
   c. Upload `ecosystem.config.js` to `/opt/arl-trans/ecosystem.config.js`
   d. SSH: `cd /opt/arl-trans && pm2 start ecosystem.config.js --only arl-worker && pm2 save`
   e. SSH: `pm2 logs arl-worker --lines 20` — verify polling starts, no crashes
3. After confirming arl-worker is stable (2 min, no PM2 restarts): start Sessions D and E
4. Approve the 2 pending Dec Team3 batches + reject Test8 from the Water Reports page

**What was done (session 27 — 2026-12-07, checkpoint + video prep):**

- No code changes this session.
- Live team demo was **postponed** — next session goal is to record a **video walkthrough** for the team instead.
- App is live and stable at `https://arltransops.com`.

**Current app state (as of 2026-12-07):**
- VPS: arl-dashboard (online, 18 restarts), arl-worker (online, 95 restarts, stable 7h+ uptime), arl-redact (online, 7 restarts). CPU ~10% idle.
- Water Reports: 17 approved, 1 rejected (Test8), 1 pending_review (new batch arrived Dec 5 — needs approval before recording)
- Delivery Orders: ~268 pending_redaction, 4 needs_manual_review, 1 sent
- 16 DOs in DB have comma-separated container numbers (e.g. `WHSU5230321,WHSU5611441`) — Claude returned both containers in one field. Lorene needs to manually correct these in the Review stage. New DOs going forward are split correctly (fix deployed Dec 4).
- Sheets queue: 0 pending — clean.

**Before recording the video:**
1. Approve the 1 pending water report at `/water-report` → triggers Sheets write, good live demo
2. Send a fresh DO email (PDF attachment) to `test-app@clarkeysai.com` — wait 60s — it will appear in `/wf-do`
3. Send a fresh water report email (xlsx) — wait 60s — it will appear in `/water-report`
4. Have Google Sheet open in separate tab to show Sheets updating live

**Video demo flow (suggested):**
1. Dashboard (`/`) — stat cards, LFD donut, location chart, weekly arrivals
2. Water Reports (`/water-report`) — show fresh pending batch → Approve → Sheets → show blue rows in Sheet
3. DO Redaction (`/wf-do`) — open fresh DO → redact → stamp logo → Review fields → Mark as Sent
4. Admin (`/admin`) — Gmail connected, pollers running, force scan button
5. Close with dashboard refreshed showing updated numbers

**Standard deploy (if any changes needed before recording):**
```bash
cd dashboard && npm run build && node upload-build.mjs
```

**What was done (session 26 — 2026-12-04, end-to-end audit + bug fixes):**

**Audit findings:**
- VPS stable: arl-dashboard (18 restarts, online), arl-worker (95 restarts, stable 20m+ uptime), arl-redact (7 restarts). CPU 8–13% idle.
- Phase 2 approve route confirmed deployed (compiled code uses `enqueueSheetWrite` as minified `e.BB`). `sheets_queue` table empty — no new batches approved since Phase 2 deploy, expected.
- 16 DOs in DB have comma-separated container numbers (e.g. `WHSU5230321,WHSU5611441`). Root cause: Claude returns both containers in one field for multi-container PDFs; `normalizeContainer` strips spaces but preserves comma. These 16 need manual review by Lorene.
- 50 emails per poll hitting maxResults cap every cycle — inbox has accumulated many unread non-DO emails. Not a code bug — `isGmailSkipped` prevents re-classifying them, new emails appear at position 1 (newest-first).

**Bugs fixed (commit `2e9d9f4`):**
1. **Multi-container DO expansion** (`worker/poller-do.ts`, `dashboard/lib/poller.ts`): After `parseAllDOsFromPdf`, if any entry has comma-separated `containerNumber`, it's expanded into separate entries — one DO per container. Fix applies to all new incoming DOs going forward.
2. **WF1BatchList retry button** (`dashboard/components/WF1BatchList.tsx`): Added `lastSyncedId` state so "Retry" after failed sync targets the batch that just failed, not the first approved batch.

**Deployed:** `upload-build.mjs` (dashboard build) + SFTP upload of `worker/poller-do.ts` + `dashboard/lib/poller.ts` to VPS, worker restarted.

**What was done (session 25 — 2026-12-04, full rebuild deploy + end-to-end audit):**

**Parallel sessions completed all phases:**
- Phases 0–4 implemented by parallel sessions (Sessions D and E ran alongside main session)
- All work was uncommitted on master / `phase-2-3-implementation` branch — audited and committed in this session

**Branch cleanup + commits (this session):**
- Found `phase-2-3-implementation` branch was already checked out by a parallel session
- Committed all loose work in logical groups: Phase 0 (ClientDate, WeeklyArrivalsTable), Phase 2 (sheets_queue DB tables + CRUD + worker processor), Phase 3 (poll_signals, watch_state, gmail-watcher, gmail-push route), Phase 4 (SSE events route, AutoRefresh via EventSource)
- Fixed worker `tsconfig.json` — added `typeRoots` pointing to `../dashboard/node_modules/@types` to resolve `randomUUID` TS error
- Fixed `.gitignore` — added `nextjs-min.tar.gz`, `.superpowers/`
- Fixed `proxy.ts` — added `/api/gmail-push` to public routes
- Merged `phase-2-3-implementation` → master, pushed to GitHub (25 commits ahead)

**Full deploy to VPS:**
- Dashboard built locally (`npm run build`) + uploaded via `upload-build.mjs` → `arl-dashboard` restarted ✅
- Worker files uploaded to VPS (`/opt/arl-trans/worker/`): `index.ts`, `sheets-writer.ts`, `gmail-watcher.ts`, `tsconfig.json`
- `dashboard/lib/db.ts` and `dashboard/lib/gmail.ts` uploaded (Phase 2+3 functions — tsx reads source directly, not build artifacts)
- `arl-worker` restarted — confirmed stable at 94 restarts (frozen), no new crashes
- Worker logs confirm new Phase 3 code running: `[gmail-watcher] PUBSUB_TOPIC_NAME not set — push notifications disabled (polling-only mode)`

**Current live state at arltransops.com:**
| Feature | Status |
|---|---|
| Gmail polling (7d window, staggered) | Live — CPU 13% |
| arl-worker as separate PM2 process | Live |
| Sheets write queue (Phase 2) | Live — approve responds in <1ms, writes queued |
| Gmail Pub/Sub code (Phase 3) | Live but inactive (needs GCP Pub/Sub setup) |
| SSE real-time refresh (Phase 4) | Live — dashboard refreshes on data change |
| Dashboard location normalization | Live |
| lfdUnknown / ClientDate fixes | Live |

**Batch status (as of session 25 end):**
- All batches approved or rejected — Pending: 0, Approved: 17, Rejected: 1 (Test8 already rejected)
- Dec 12/3 Stockton + Exton batches: approved ✅

**VPS state:**
- arl-dashboard (id 2): online, 17 restarts, stable
- arl-worker (id 4): online, 94 restarts (old crash loop count, frozen — no new crashes)
- arl-redact (id 1): online, 7 restarts
- CPU: 13% idle, RAM: 15%

**Standard deploy (unchanged):**
```bash
cd dashboard && npm run build && node upload-build.mjs
```

**IMPORTANT — when deploying lib changes (sheets.ts, db.ts, gmail.ts etc):**
Worker uses TypeScript source directly via tsx, NOT the Next.js build. Must upload changed lib files separately:
```js
// From dashboard/
sftp.fastPut('lib/db.ts', '/opt/arl-trans/dashboard/lib/db.ts', cb)
sftp.fastPut('lib/gmail.ts', '/opt/arl-trans/dashboard/lib/gmail.ts', cb)
// then pm2 restart arl-worker
```

**Next session — task:**
Run full end-to-end test and audit of all features:
1. Dashboard — verify stat cards, LFD donut, location bar chart, weekly arrivals table
2. Water Reports — approve a new incoming batch, verify Phase 2 spinner shows (not crash)
3. DO Redaction — submit a DO email, verify it appears, do full redact → stamp → approve flow
4. Worker logs — confirm `[sheets-writer]` fires after approve, no crash loop
5. Google Sheets — verify containers written correctly to Load Board + MCL after approve
6. Admin page — verify poller status shows correctly
7. VPS stability — check PM2 restart counts before/after testing
