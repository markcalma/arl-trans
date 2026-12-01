# ARL-Trans Checkpoint — 2026-11-25

**Status:** VPS UP ✅ — `http://72.62.199.171:3002` live. All 11 UI/UX audit fixes deployed. ARL team call today to connect live Google Sheets and demo the app.

---

## Resume Prompt

Read `WF-DO-Checkpoint-2026-11-25.md` and continue from where we left off.

---

## What Was Done This Session

### Sessions A, B, C — All 11 UI/UX Audit Fixes (fully deployed)

#### Session A — Functional fixes
| Fix | File | Change |
|-----|------|--------|
| 1 | `dashboard/app/wf-do/page.tsx` | Added `<AutoRefresh />` — WF-DO page auto-refreshes every 30s |
| 2 | `dashboard/components/WFDOList.tsx:127` | `window.location.reload()` → `router.refresh()` on Mark as Sent and Re-redact |
| 3 | `dashboard/components/WFDORedactEditor.tsx:139` | `alert()` → inline `resetError` state shown as red text below reset button |
| 4 | `dashboard/components/WFDOList.tsx:218` | `ring-1 ring-amber-200` → `border-l-4 border-amber-400` for `needs_manual_review` rows |
| 5 | `dashboard/components/WFDOList.tsx:199` | Pending empty state → "No pending DOs — inbox checked every 60 seconds" + "Run a poll now →" link to `/admin` |

#### Session B — Sidebar + confirmations
| Fix | File | Change |
|-----|------|--------|
| 6 | `dashboard/app/api/pending-counts/route.ts` (NEW) + `Sidebar.tsx` | Red badge counts on WF1 and WF-DO nav icons, refresh every 30s |
| 7 | `dashboard/components/WFDOList.tsx` + `WF1BatchList.tsx` | Two-step inline confirm on Re-redact and Reject before executing |
| 8 | `dashboard/components/layout/Sidebar.tsx` | Gmail status dot in footer (green = connected, red = disconnected → link to Admin), checks every 60s |

#### Session C — Stage persistence
| Fix | File | Change |
|-----|------|--------|
| 9 | `dashboard/lib/types.ts` + `dashboard/lib/db.ts` | `redactedAt?: string` added to `WFDOOrder` type; `redacted_at TEXT` column added to `delivery_orders` via ALTER TABLE migration; `updateDORedactedAt(id)` function added |
| 10 | `dashboard/app/api/wfdo-manual-redact/[id]/route.ts` | Calls `updateDORedactedAt(safeId)` after successful redaction |
| 11 | `dashboard/components/WFDOList.tsx` | `getStage()` reads `o.redactedAt` — if set, opens at Review stage on page reload instead of resetting to Redact |

#### Polish fixes (Priority 4)
| Fix | File | Change |
|-----|------|--------|
| 9b | `dashboard/components/WFDOList.tsx` | StageBar replaced: filled blue circle (current), grey ✓ (done), outlined (future) with connecting line |
| 10b | `dashboard/components/WFDOList.tsx` + `WFDORedactEditor.tsx` | All `rounded-full` buttons → `rounded-lg`; "Draw more boxes" / "Reset to original PDF" underlines removed |

---

## Current App State

### Live DB (VPS)
```
delivery_orders:
  pending_redaction    5
  needs_manual_review  2   (MARKLYN GROUP — needs CSNU8286755 filled manually)
  sent                 1

water_report_batches:
  pending_review       3   (2 real from podium@oocllogistics.com — 506 and 503 containers)
  approved             1
```

### Real production data flowing
- ACR Truck Dispatch Report 11/25 — 506 containers — arrived automatically ✅
- ACR Truck Dispatch Report 11/24 — 503 containers — arrived automatically ✅
- Test batch from Oct (356 containers, Mark Calma) — can be rejected

### VPS
- PM2: arl-dashboard ✅ (restart 93), arl-redact ✅ (330+), report-server ✅
- Health: `http://72.62.199.171:3002/api/health` → `{"ok":true}`
- Google Sheets connected:
  - Master Container List: `1xvVxoJwhTOcLbEOELY1boy8hVnFLhCvZx7DIoCxJ0wQ`
  - Load Board: `1u061ygyw8iUnle_zthnuKy9wRaAbb-RJIzxrnTleKl8`

### Git
- All changes committed and pushed to `github.com/markcalma/arl-trans`
- Last meaningful commits: Session A/B/C fixes, polish fixes

---

## Today's Call — ARL Team Demo

**Plan (confirmed with Greg):**
1. Connect the 2 real ARL Google Sheets
2. Walk Gary and Lorene through the app live
3. Run parallel to their manual process for ~1 week to validate
4. Go live next week

**What to do during the call:**

### Step 1 — Get Sheet IDs from Gary
Open each Google Sheet, grab the ID from the URL:
```
https://docs.google.com/spreadsheets/d/[THIS_IS_THE_ID]/edit
```
Need both: Load Board ID and Master Container List ID.

### Step 2 — Share sheets with the app's Gmail account
- Gary clicks Share on each sheet
- Adds the Gmail address the app uses (visible at `/admin` → Gmail status)
- Sets permission to Editor

### Step 3 — Update VPS (give me the IDs, I'll run this)
```bash
node vps.mjs "sed -i 's|GOOGLE_SHEET_ID_MASTER=.*|GOOGLE_SHEET_ID_MASTER=NEW_ID|' /opt/arl-trans/dashboard/.env.local && sed -i 's|GOOGLE_SHEET_ID_LOADBOARD=.*|GOOGLE_SHEET_ID_LOADBOARD=NEW_ID|' /opt/arl-trans/dashboard/.env.local && pm2 restart arl-dashboard"
```
No rebuild needed — env vars are read at startup.

### Step 4 — Demo flow
1. Show WF1: pending batches → Gary clicks Approve → Sheets → they see it appear in their Load Board
2. Show WF-DO: open a pending DO → Lorene goes through Redact → Review → Mark as Sent → they see it in Master Container List

### Decision to make on the call
The 3 pending WF1 batches (503 and 506 containers from real ACR reports) — approve to their real Sheets today, or wait until next week? Decide before anyone clicks Approve.

---

## Google Sheets Column Mappings (for reference)

### Load Board — columns written by WF1 (Approve → Sheets)
Tab is auto-selected by delivery destination:

| Column | Data |
|--------|------|
| A | SSL Free Days |
| B | SSL (carrier line) |
| D | Size |
| E | Container # |
| F | House BOL |
| H | REF # |
| J | ETA |
| K | Delivery Location |
| L | Terminal |

New rows highlighted **blue**. Existing container # → partial update only (no duplicate rows).

### Load Board tab routing
| Destination contains… | Tab |
|----------------------|-----|
| STOCKTON | STOCKTON |
| CARSON | CARSON |
| VACAVILLE | VACAVILLE |
| OAKLAND | OAKLAND (Direct Del Sister Comp) |
| EXTON / PA / PENNSYLVANIA | Exton / PA |
| NY / NJ / NEWARK / ELIZABETH | NEW NY/NJ LANES |
| ONTARIO / FONTANA / CHINO / RANCHO CUCAMONGA | Ontario Amer |
| CALIFORNIA INNOVATIONS | New Ontario (California Innovations) |
| Anything else | NEW NY/NJ LANES (default, with console warning) |

### Master Container List — columns written by WF1
Tab: **"Original"**

| Column | Data |
|--------|------|
| A | Date slot ("3-17") |
| B | Container # |
| D | BOL |
| E | PO # |
| F | Terminal |
| G | Size |
| H | Delivery Location |
| J | SSL (carrier line) |
| O | ETA |

### Load Board — columns written by WF-DO (Mark as Sent)
Same tab routing by consignee address.

| Column | Data |
|--------|------|
| E | Container # |
| F | House BOL |
| I | Date DO Received |
| J | ETA |
| K | Delivery Location |
| L | Terminal |

### Master Container List — columns written by WF-DO (Mark as Sent)
Tab: **"Original"**

| Column | Data |
|--------|------|
| A | Date slot |
| B | Container # |
| D | BOL (Master BL) |
| F | Terminal (Port Location) |
| H | Delivery Location (Consignee Address) |
| I | Customer |
| K | "LT M-DD-YY" (date DO sent to carrier) |
| N | Consignee |
| O | ETA |

**WF1 and WF-DO write different columns in the same row** — they never overwrite each other's data.

---

## Pending — External Blockers

| Item | Who | Status |
|------|-----|--------|
| Connect real ARL Google Sheets | Gary (today's call) | Pending — getting IDs on call |
| 11 missing Load Board tab keywords | Gary | Pending — confirm destination names |
| ops@arl-trans.com shared inbox | IT | Pending — IT to configure |
| HTTPS + domain | Mark | Pending — pick subdomain → 20 min setup |

---

## After HTTPS — Gmail Push Notifications

Once HTTPS is set up, replace the 60s polling loop with instant Gmail push (Pub/Sub):
- Gmail notifies the endpoint the moment an email arrives → 2-3 second processing instead of up to 60s
- Requires: HTTPS endpoint + Google Cloud Pub/Sub topic (free tier) + `gmail.users.watch()` renewed every 7 days
- Effort: ~1 session
- Polling stays as fallback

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

Check logs:
```bash
node vps.mjs "pm2 logs arl-dashboard --lines 50 --nostream"
```

If arl-redact crashes:
```bash
node vps.mjs "fuser -k 8000/tcp && sleep 2 && pm2 restart arl-redact"
```

---

## WF2/WF3 (Future)

Dispatch + Invoice workflows. Waiting on PortPro API access from Gary. Routes/pages exist in codebase but not linked in nav.
