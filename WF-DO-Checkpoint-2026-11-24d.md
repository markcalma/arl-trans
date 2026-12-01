# ARL-Trans Checkpoint — 2026-11-24d

**Status:** VPS UP ✅ — `http://72.62.199.171:3002` live. 5 real DOs in dashboard. Next: implement metadata-first email classification.

---

## Resume Prompt

Read `WF-DO-Checkpoint-2026-11-24d.md` and implement the metadata-first email classification improvement described in the Next Task section below.

---

## Next Task — Metadata-First Email Classification

**What it is:** A two-step fetch pattern in `dashboard/lib/gmail.ts` that reduces Gmail API payload by ~80% for non-DO emails.

**Current flow (all 3 pollers):**
```
messages.list → [50 IDs]
  for each ID:
    messages.get(format: 'full')   ← downloads entire email (all MIME, inline images, HTML)
    extractBodyText()
    Claude Haiku: classify
    if NO → skip cache
    if YES → extractAttachments() → parse → ingest
```

**Target flow:**
```
messages.list → [50 IDs]
  for each ID:
    messages.get(format: 'metadata')   ← just headers + 150-char snippet, tiny payload
    Claude Haiku: classify on subject + snippet
    if NO → skip cache (never touched full email)
    if YES:
      messages.get(format: 'full')     ← only now fetch the full email
      extractAttachments()
      parse + ingest
```

**Key detail:** The Gmail `metadata` format returns headers (Subject, From, Date) + a `snippet` field (plain text preview, ~150 chars). The `full` format returns everything including base64-encoded attachment data. For classification, subject + snippet is sufficient — DO subjects are distinctive ("Fwd: THREADED FASTENERS D/O", "RE: USF Delivery Order WHSU6480433").

**Files to change:**
- `dashboard/lib/gmail.ts` — `pollNewDOs()`, `pollWaterReportEmails()`, `pollETAUpdateEmails()`
- The `extractBodyText()` call moves to after the YES branch (or uses snippet instead)
- The `classifyEmailAsDO(subject, bodyText)` call uses `snippet` instead of full body text
- Signatures of classify functions in `dashboard/lib/claude.ts` don't need to change — `snippet` is just a shorter string passed as `bodyText`

**What does NOT change:**
- The WF1 filename shortcut (`/ACR.*Truck.*Dispatch/i`) — still runs before any fetch
- The skip cache logic — same DB checks
- The force scan `force` param — just changes the query string, unrelated
- Claude model choices — Haiku classify, Sonnet parse

**Effort:** ~30 min. Build + deploy after.

---

## Current State

### Git
- Last commit: `d94d3ce` — feat: force scan, persistent skip cache, WF-DO resync, container normalization
- Pushed to `github.com/markcalma/arl-trans`

### VPS (72.62.199.171)
- PM2: arl-dashboard ✅, arl-redact ✅, report-server ✅
- arl-redact port conflict permanently fixed (start.sh kills port 8000 before uvicorn)
- SQLite daily backup cron at 2am, 7-day retention

### Database (live DOs)
```
Container     Status               Notes
-----------   -------------------  -----------------------------------------
TEMU4227030   pending_redaction    Gary Englade — THREADED FASTENERS
WHSU6480433   pending_redaction    Gary Englade — USF Excel DO
HAMU1400156   pending_redaction    Edward Shreve — WESTLAKE PIPE
(empty×2)     needs_manual_review  Kiblin/Livingston — MARKLYN GROUP (fill in CSNU8286755)
BSIU3095542   pending_redaction    Mark Calma (old test)
ONEU5574796   sent                 Mark Calma (old test, processed)
ONEU5574796   pending_redaction    Mark Calma (old test, duplicate)
```

---

## Pending (waiting on others)

| Item | Who | Status |
|------|-----|--------|
| HTTPS + domain | Mark | Pick subdomain → AI sets up Nginx + Let's Encrypt |
| Load Board tab keywords | Gary | 11 missing locations |
| Test sheets | Gary | Share test sheet links |
| ops@arl-trans.com inbox | IT | Configure shared inbox |

---

## SSH / VPS Management

From `dashboard/` directory:
```bash
node vps.mjs "command"       # run command on VPS
node upload-build.mjs        # build + tar + upload + restart
```

VPS credentials: `root@72.62.199.171` / `Bugoykini.72893`

Deploy sequence:
```bash
npm run build
node upload-build.mjs
```

If arl-redact crashes:
```bash
node vps.mjs "fuser -k 8000/tcp && sleep 2 && pm2 restart arl-redact"
```
