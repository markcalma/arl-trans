# ARL-Trans Checkpoint — 2026-11-24e

**Status:** VPS UP ✅ — `http://72.62.199.171:3002` live. Metadata-first classification deployed. Full UI/UX audit complete. Ready for UI fixes.

---

## Resume Prompt

Read `WF-DO-Checkpoint-2026-11-24e.md` and implement Session A UI/UX fixes described in the Next Task section below.

---

## What Was Done This Session

### 1. Metadata-First Email Classification (commit `ded0f36`)

Implemented two-step fetch pattern in `dashboard/lib/gmail.ts` for all 3 pollers:

**Before:** `messages.get(format:'full')` for every unseen email (downloads entire MIME, inline images, base64 attachments, then classifies)

**After:**
1. `messages.get(format:'metadata', metadataHeaders:['Subject','From','Date'])` → tiny payload (headers + 150-char snippet)
2. Claude classifies on subject + snippet → if NO, skip cache (never touched full email)
3. `messages.get(format:'full')` → only after confirmed DO/water report/ETA

**Result:** ~80% reduction in Gmail API data transfer. For 50 emails per poll where ~47 are non-DOs, only 3 full fetches happen instead of 50.

**WF1 filename shortcut replaced:** Old code used `extractFilenamesFromPayload(payload)` to check attachment filenames before Claude — required a full payload. Replaced with subject-line check: `/ACR.*Truck.*Dispatch/i` and `/AMERCARE/i` on the subject. `extractFilenamesFromPayload` function removed.

### 2. Full UI/UX Audit

Audited all pages, components, and live DB state. See audit findings below.

---

## Next Task — Session A UI/UX Fixes

**5 changes, ~45 min, high daily impact on Lorene's workflow.**

### Fix 1: Add AutoRefresh to WF-DO page

File: `dashboard/app/wf-do/page.tsx`

Add `<AutoRefresh />` import and component (same as WF1 page does):
```typescript
import { AutoRefresh } from '@/components/AutoRefresh'
// Add inside the returned JSX:
<AutoRefresh />
```

### Fix 2: Replace window.location.reload() with router.refresh()

File: `dashboard/components/WFDOList.tsx` — line 127

```typescript
// BEFORE:
window.location.reload()

// AFTER:
import { useRouter } from 'next/navigation'
// Add: const router = useRouter()
router.refresh()
```

The component already imports useRouter for other purposes — just add it to the existing imports and replace the reload call.

### Fix 3: Replace alert() with inline error display in RedactEditor

File: `dashboard/components/WFDORedactEditor.tsx` — line 139

Currently: `alert(data.error ?? 'Reset failed')`

Replace with an inline `resetError` state string displayed as red text below the reset button, same pattern as `markError` in WFDOList.

### Fix 4: needs_manual_review row left border stripe

File: `dashboard/components/WFDOList.tsx` — line 218

```typescript
// BEFORE:
o.status === 'needs_manual_review' ? 'ring-1 ring-amber-200' : ''

// AFTER:
o.status === 'needs_manual_review' ? 'border-l-4 border-amber-400' : 'border-l-4 border-transparent'
```

### Fix 5: Better empty state text

File: `dashboard/components/WFDOList.tsx` — the empty state div (around line 199)

```typescript
// BEFORE:
<p className="text-[14px] text-muted">No delivery orders to show.</p>

// AFTER (for 'pending' tab):
<p className="text-[14px] text-muted">No pending DOs — inbox is checked every 60 seconds.</p>
<p className="text-[13px] text-muted mt-1">
  <a href="/admin" className="text-blue-600 hover:underline">Run a poll now →</a>
</p>
```
(Only show the link on the pending tab, not sent/all.)

---

## Session B — Sidebar badges + confirmations (~1.5h)

**Next after Session A.**

### Fix 6: Pending count badges in sidebar

File: `dashboard/components/layout/Sidebar.tsx`

The sidebar is a client component. It needs to fetch counts. Options:
- Option A: Convert layout to pass counts as props (server-side, cleanest)
- Option B: Sidebar fetches `/api/poller-status` and derives counts (already available but doesn't return DO/WF1 counts)
- Option C: New `/api/pending-counts` route that returns `{ doCount: number, wf1Count: number }` from SQLite

Recommended: Option C — add `/api/pending-counts/route.ts`, call it from Sidebar with a 30s interval.

Badge UI: small red circle with number, top-right of the nav icon:
```
Water Report  WF1   [2]
DO Redaction  WF-DO [7]
```

### Fix 7: Inline confirmation for Re-redact and Reject

For Re-redact (WFDOList.tsx): replace the button with a two-step confirm:
- Click "Re-redact" → button text changes to "Are you sure? This resets all boxes. Click again to confirm." + Cancel link
- Second click executes

For Reject (WF1BatchList.tsx): same pattern.

### Fix 8: Gmail status dot in sidebar footer

Sidebar fetches `/api/auth/gmail/status` on mount. Shows a small dot:
- Green dot + "Gmail connected" (collapsed: green dot only)
- Red dot + "Gmail disconnected — go to Admin" (collapsed: red dot)

---

## Session C — Stage persistence (~1h)

**After Session B.**

### Fix 9-11: redacted_at column

1. `lib/db.ts` — add `redacted_at TEXT` column to `delivery_orders` table in `migrate()`. Add `updateDORedactedAt(id: string)` function.
2. `app/api/wfdo-manual-redact/[id]/route.ts` — call `updateDORedactedAt(id)` after successful redaction.
3. `dashboard/components/WFDOList.tsx` — in `getStage()`, check `o.redacted_at`: if set, start at 'review' instead of 'redact'.

---

## Current State

### Git
- Last commit: `ded0f36` — perf: metadata-first email classification
- Pushed to `github.com/markcalma/arl-trans`

### VPS (72.62.199.171)
- PM2: arl-dashboard ✅ (uptime 12m after deploy), arl-redact ✅, report-server ✅
- arl-dashboard restart count: 89 (normal — includes dev restarts)
- arl-redact restart count: 330+ (port conflict was fixed in start.sh permanently)

### Database (live)
```
Delivery orders:
  pending_redaction    5   (ready to process)
  needs_manual_review  2   (MARKLYN GROUP — Lorene fills in CSNU8286755)
  sent                 1   (old test)

Water reports:
  pending_review       2   (Gary needs to approve → Sheets)
  approved             1
```

---

## UI/UX Audit Summary

### What Works Well
- Dark sidebar + light content — good visual separation
- 3-stage WF-DO flow (Redact → Review → Send) — logical
- Status badges (yellow/green/gray) — clear at a glance
- Result banners with per-tab Sheets breakdown on WF1 approve
- Collapsible rows — good density
- Admin poller diagnostics — clean

### Issues by Priority

**Priority 1 — Functional (Session A):**
| # | Issue | File | Fix |
|---|---|---|---|
| 1 | WF-DO never auto-refreshes | app/wf-do/page.tsx | Add `<AutoRefresh />` |
| 2 | `window.location.reload()` after Mark as Sent — hard flash | WFDOList.tsx:127 | `router.refresh()` |
| 3 | `alert()` for reset error — inconsistent | WFDORedactEditor.tsx:139 | Inline error state |
| 4 | `needs_manual_review` amber ring too subtle | WFDOList.tsx:218 | Left border stripe |
| 5 | Empty state gives no guidance | WFDOList.tsx:199 | Add poll link + 60s note |

**Priority 2 — Workflow (Session B):**
| # | Issue | Fix |
|---|---|---|
| 6 | No pending counts in sidebar | `/api/pending-counts` + badge in Sidebar |
| 7 | No confirm before Re-redact/Reject | Two-step inline confirm |
| 8 | Gmail health not visible outside Admin | Status dot in sidebar footer |

**Priority 3 — Stage persistence (Session C):**
| # | Issue | Fix |
|---|---|---|
| 9 | Redaction stage resets on page reload | `redacted_at` DB column |
| 10 | `getStage()` doesn't read DB state | Check `o.redacted_at` |

**Priority 4 — Polish (future):**
- Button shape inconsistency (rounded-full vs rounded-lg vs underline text)
- Stage bar needs filled circle indicators (not just text)
- Font size fragmentation (text-[12px] vs text-xs vs text-sm)

---

## Pending (waiting on others)

| Item | Who | Status |
|------|-----|--------|
| HTTPS + domain | Mark | Pick subdomain → AI sets up Nginx + Let's Encrypt (~20 min) |
| Load Board tab keywords | Gary | 11 missing locations |
| Test sheets | Gary | Share test sheet links |
| ops@arl-trans.com inbox | IT | Configure shared inbox |

---

## Architecture Note (from this session)

The metadata-first polling is now the ceiling of what a polling architecture can offer. The only remaining improvement is **Gmail Push Notifications (Pub/Sub)**:
- Gmail notifies your endpoint instantly when email arrives → no 60s delay
- Requires HTTPS (already on roadmap) + a Google Cloud Pub/Sub topic (free tier)
- Effort: ~1 session after HTTPS is set up
- The polling code stays as fallback; push replaces the 60s timer as the trigger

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
