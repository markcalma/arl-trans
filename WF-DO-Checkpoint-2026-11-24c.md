# ARL-Trans Checkpoint — 2026-11-24c

**Status:** VPS is UP ✅ — dashboard live at `http://72.62.199.171:3002`. 5 real DOs in the inbox ready to process.

---

## What Was Done This Session

### 1. Force Scan — 5 Real DOs Captured

Previous session deployed the VPS. This session found that the `newer_than:7d` Gmail filter was hiding all old test emails. Added a force scan mode and triggered it — 5 real DOs ingested from the test inbox.

**Emails captured:**

| Container | Sender | Status | Notes |
|---|---|---|---|
| TEMU4227030 | Gary Englade (forwarded) | pending_redaction | THREADED FASTENERS |
| WHSU6480433 | Gary Englade (USF Excel) | pending_redaction | USF format |
| HAMU1400156 | Edward Shreve (eshreve@pagejones.com) | pending_redaction | WESTLAKE PIPE |
| *(empty)* | Kiblin / Livingston | needs_manual_review | MARKLYN GROUP merged PDF — 2 entries, fill in CSNU8286755 manually |
| *(empty)* | Kiblin / Livingston | needs_manual_review | MARKLYN GROUP merged PDF — 2nd container entry |

### 2. Changes Deployed (commit `d94d3ce`)

| Change | File | Detail |
|---|---|---|
| 90d Gmail window | `lib/gmail.ts` | Was `newer_than:7d` → now `newer_than:90d` in all 3 pollers |
| Force scan mode | `lib/gmail.ts`, `lib/poller.ts`, `app/api/poll-now/*/route.ts` | Removes `is:unread` filter — catches already-read emails; triggered by admin "Force scan" button |
| Persistent skip cache | `lib/db.ts`, `lib/gmail.ts` | `skipped_gmail_ids` table in SQLite replaces in-memory Sets — survives restarts, prevents quota 403s |
| WF-DO Re-sync button | `app/api/wfdo-resync/[id]/route.ts`, `components/WFDOList.tsx` | "Re-sync to Sheets" button in sent section, mirrors WF1 pattern |
| Container normalization | `lib/poller.ts` | Strips spaces + uppercases container #s on ingest (`HAMU 1400156` → `HAMU1400156`) |
| upload-build.mjs path fix | `dashboard/upload-build.mjs` | Local `nextjs-min.tar.gz` instead of `/tmp/` — Windows tar.exe can't handle drive-letter paths |
| arl-redact port fix | VPS `/opt/arl-trans/redact/start.sh` | Adds `fuser -k 8000/tcp` before uvicorn — permanent fix for 330-restart crash loop |
| SQLite daily backup | VPS cron | `0 2 * * *` — copies arl.db with date suffix, 7-day retention |

### 3. arl-redact Port Conflict Fixed

arl-redact had 330+ restarts because an orphan uvicorn process was holding port 8000 after PM2 restarts. Fixed in two ways:
- **Immediate:** `fuser -k 8000/tcp && pm2 restart arl-redact`
- **Permanent:** `/opt/arl-trans/redact/start.sh` now kills port 8000 before starting uvicorn

---

## Current State

### Git
- Last commit: `d94d3ce` — feat: force scan, persistent skip cache, WF-DO resync, container normalization
- Pushed to `github.com/markcalma/arl-trans`

### VPS (72.62.199.171)
- PM2: arl-dashboard ✅, arl-redact ✅, report-server ✅
- Dashboard: `http://72.62.199.171:3002` → healthy, `/api/health` returns `{"ok":true}`
- Pollers: running every 60s, persistent skip cache active

### Database (live DOs)
```
Container     Status               Sender / Notes
-----------   -------------------  -----------------------------------------
TEMU4227030   pending_redaction    Gary Englade — THREADED FASTENERS
WHSU6480433   pending_redaction    Gary Englade — USF Excel DO
HAMU1400156   pending_redaction    Edward Shreve — WESTLAKE PIPE
(empty×2)     needs_manual_review  Kiblin/Livingston — MARKLYN GROUP (CSNU8286755)
BSIU3095542   pending_redaction    Mark Calma (old test)
ONEU5574796   sent                 Mark Calma (old test, already processed)
ONEU5574796   pending_redaction    Mark Calma (old test, duplicate from merged PDF)
```

---

## Gaps / Known Issues

| Issue | Status | Action |
|---|---|---|
| MARKLYN GROUP — no container # | In DB as `needs_manual_review` | Lorene fills in CSNU8286755 manually in dashboard |
| "CONTAINER REPORT" xlsx format | No containers parsed (new format?) | Gary to confirm if STOCKTON/EXTON xlsx is a new water report format |
| No HTTPS | Pending domain from Mark | Mark picks subdomain → AI sets up Nginx + Let's Encrypt (~20 min) |
| Load Board tab keywords | Waiting on Gary | 11 missing locations — Gary to confirm tab names |
| Test sheets | Waiting on Gary | Gary to share test sheet links |
| ops@arl-trans.com inbox | Waiting on IT | IT to set up shared inbox |

---

## Resume Prompt

Read `WF-DO-Checkpoint-2026-11-24c.md` and continue.

### Step 1 — Test the Full WF-DO Workflow (NEXT)

Open `http://72.62.199.171:3002` → log in → go to **WF-DO** page.

5 DOs are waiting. Work through one PDF DO end-to-end:
1. Click it → draw redaction boxes → **Apply**
2. Place ARL-Trans logo if needed
3. **Next: Review** → check/edit parsed fields
4. **Next: Prepare to Send** → copy subject + body → Download PDF
5. Send from your own Gmail → return and click **Mark as Sent**

For the MARKLYN GROUP entries: click to expand → manually type `CSNU8286755` in the Container # field → Mark as Sent.

### Step 2 — Set Up HTTPS (waiting on Mark)

Mark chooses a subdomain (e.g. `dashboard.arl-trans.com`) and points it at `72.62.199.171`.

Then:
```bash
# AI runs these on VPS:
apt install nginx certbot python3-certbot-nginx
# Configure nginx reverse proxy to port 3002
# certbot --nginx -d dashboard.arl-trans.com
```

### Step 3 — Add Load Board Tab Keywords (waiting on Gary)

Once Gary confirms tab names for missing locations, add keyword mappings to `resolveLoadBoardTab()` in `dashboard/lib/sheets.ts`.

### Step 4 — Switch to Test Sheets (waiting on Gary)

Once Gary shares test sheet links, update `GOOGLE_SHEET_ID_LOADBOARD` and `GOOGLE_SHEET_ID_MASTER` in VPS `.env.local`.

### Step 5 — Set up ops@arl-trans.com (waiting on IT)

Once IT configures the shared inbox:
1. Run OAuth re-auth pointing at the new address
2. Update `OAUTH_REDIRECT_URI` in `.env.local` if needed

---

## SSH / VPS Management

From `dashboard/` directory:
```bash
node vps.mjs "command"       # run command on VPS
node upload-build.mjs        # build + upload + restart (webpack, local tar)
```

VPS credentials: `root@72.62.199.171` / `Bugoykini.72893`

Deploy sequence (after any code change):
```bash
# Local (from dashboard/):
npm run build
node upload-build.mjs
```

PM2 quick commands:
```bash
node vps.mjs "pm2 list"
node vps.mjs "pm2 logs arl-dashboard --lines 30 --nostream"
node vps.mjs "pm2 restart arl-dashboard"
```

If arl-redact crashes again:
```bash
node vps.mjs "fuser -k 8000/tcp && sleep 2 && pm2 restart arl-redact"
```

---

## Admin Panel Features

**`http://72.62.199.171:3002/admin`**

- **Run now** — triggers an immediate poll (unread emails, 90d window)
- **Force scan** — triggers poll with no `is:unread` filter (catches read emails too); use this to pick up any newly forwarded emails that were opened before the poller ran

---

## Technical Notes

**Why 90d instead of 7d:**
- Old test emails from October were invisible to the 7d filter
- 90d catches any email from the last quarter — appropriate for ops use

**Force scan design:**
- `pollNewDOs(force=true)` removes `is:unread` from Gmail query
- `gmailIdExists()` deduplication prevents re-ingesting already-processed emails
- `isGmailSkipped()` prevents re-classifying already-rejected emails (uses persistent DB table)
- Force scan is admin-only — not used by the automatic 60s interval

**Persistent skip cache:**
- Table: `skipped_gmail_ids (gmail_id, workflow, skipped_at)`
- Replaces in-memory Sets that cleared on every restart
- Was causing quota 403s: 86 restarts × 50 emails × 2 pollers = thousands of wasted Gmail API calls

**Container normalization:**
- Claude occasionally returns container numbers with spaces (e.g., `HAMU 1400156`)
- ISO 6346 format: 4 letters + 7 digits, no spaces
- `normalizeContainer()` strips all whitespace and uppercases on ingest
