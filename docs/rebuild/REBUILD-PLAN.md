# ARL-Trans — Rebuild Plan

This document defines the full rebuild as independent phases. Each phase has a
self-contained spec so a fresh Claude session can pick it up and execute without
needing to re-read all of CLAUDE.md.

---

## Execution Graph

```
Phase 0 — Data Quality          ──────────────────────────────► done  (independent)
Phase 4 — Real-time UI          ──────────────────────────────► done  (independent)
Phase 1 — Worker Separation     ──────────────────────► Phase 2 ──► done
                                                     └──► Phase 3 ──► done
```

**Can start in parallel right now:** Phase 0, Phase 1, Phase 4
**Start after Phase 1 is merged:** Phase 2, Phase 3

---

## Phase 0 — Data Quality
**Status:** Ready to start | No dependencies | ~2 hours

### Problem
Destination strings are stored raw (`"Stockton, California"` from ACR xlsm,
`"STOCKTON"` from Team Three). They get normalized at read time on every
dashboard load. 462 containers have no LFD because their source had no ETA or
no freeDays. The dashboard "Active Containers" count excludes them silently.

### What to build

**0A — Normalize destination at write time**

In `lib/wf1-parser.ts`, after each container is built, run it through a
`normalizeDestination()` function before returning. This is the same logic
that's currently in `lib/db.ts getDashboardData()`.

Target canonical values:
- `"Stockton"` — any variant of Stockton CA
- `"Exton / PA"` — any variant of Exton PA / Pennsylvania
- `"Vacaville"`, `"Carson"`, `"Oakland"`, `"Ontario"`, `"NY / NJ"`

After this change: containers in DB always have clean destination strings.
Remove the `normalizeLocation()` function from `db.ts` since it's no longer
needed.

**0B — Backfill existing DB containers**

Write a one-off script `scripts/normalize-destinations.mjs` that:
1. Reads all `water_report_batches` rows
2. Parses containers JSON
3. Normalizes each `destination` field
4. Writes the updated JSON back

Run on VPS via SSH after deploying 0A.

**0C — Include containers without LFD in dashboard total**

In `getDashboardData()`, change the LFD bucketing:
- Containers without LFD → put in `lfdSafe` (or a new `lfdUnknown` bucket)
- Do NOT skip them with `if (!c.lfd) continue`
- Dashboard "Active Containers" should equal total unique containers across all
  approved batches, not just containers with LFD

If using a separate bucket, label it "No deadline set" and show it in a neutral
color (gray) on the donut chart.

### Files to modify
- `lib/wf1-parser.ts` — add `normalizeDestination()`, apply at build time
- `lib/db.ts` — remove `normalizeLocation()`, fix LFD bucketing
- `scripts/normalize-destinations.mjs` — NEW one-off backfill script

### Acceptance criteria
- Dashboard shows same container count whether or not they have LFD
- No duplicate location bars on the chart
- Existing `compare-gary.mjs` still passes after backfill

---

## Phase 1 — Worker Separation
**Status:** Ready to start | No dependencies | ~3 hours | **Foundation for Phases 2 and 3**

### Problem
The Next.js web server and all background work (Gmail polling, Claude
classification, Sheets writes) run in the same Node.js process via
`instrumentation.ts`. When a poller fires and makes 50 Gmail API calls plus
Claude classification calls, the web server shares the same event loop and
slows down or crashes.

### What to build

Create a standalone `worker/` directory at the repo root (sibling to
`dashboard/`). The worker is a plain Node.js process, not part of Next.js.

```
arl-trans/
├── dashboard/        (Next.js — web only)
├── worker/           (NEW — background jobs only)
│   ├── index.ts      (entry point, starts all job runners)
│   ├── poller-do.ts  (WF-DO Gmail polling — moved from dashboard/lib/poller.ts)
│   ├── poller-wf1.ts (WF1 Gmail polling)
│   ├── poller-eta.ts (ETA update polling)
│   ├── poller-t3.ts  (Team Three polling)
│   └── tsconfig.json
├── redact/
└── shared/           (NEW — types shared between worker and dashboard)
    └── types.ts      (WFDOOrder, WF1Batch, WF1Container — moved from dashboard/lib/types.ts)
```

**Key rule:** Worker reads/writes SQLite directly. It never makes HTTP calls to
the dashboard. Dashboard reads SQLite and never calls Gmail/Sheets directly
(only via API routes that queue work).

**shared/types.ts** — Move type definitions here. Both `dashboard/lib/types.ts`
and `worker/` import from `../../shared/types`.

**worker/index.ts** — Entry point:
```typescript
import { runDoPoll } from './poller-do'
import { runWF1Poll } from './poller-wf1'
import { runETAUpdatePoll } from './poller-eta'
import { runTeamThreePoll } from './poller-t3'

console.log('[worker] Starting — polling every 60s')
runDoPoll()
setInterval(runDoPoll, 60_000)
setTimeout(() => { runWF1Poll(); setInterval(runWF1Poll, 60_000) }, 15_000)
setTimeout(() => { runETAUpdatePoll(); setInterval(runETAUpdatePoll, 60_000) }, 30_000)
setTimeout(() => { runTeamThreePoll(); setInterval(runTeamThreePoll, 60_000) }, 45_000)
```

**dashboard/instrumentation.ts** — Remove `startPoller()` call entirely. The
dashboard no longer starts any background work.

**PM2 ecosystem.config.js** at repo root:
```js
module.exports = {
  apps: [
    {
      name: 'arl-dashboard',
      cwd: './dashboard',
      script: 'node_modules/.bin/next',
      args: 'start',
      env: { PORT: 3002, NODE_ENV: 'production' },
    },
    {
      name: 'arl-worker',
      cwd: './worker',
      script: 'node_modules/.bin/tsx',
      args: 'index.ts',
      env: { NODE_ENV: 'production' },
    },
    {
      name: 'arl-redact',
      cwd: './redact',
      script: './start.sh',
      interpreter: 'bash',
    },
  ]
}
```

### Worker dependencies
Worker needs its own `package.json` with:
- `better-sqlite3` (read/write SQLite)
- `googleapis` (Gmail, Sheets)
- `@anthropic-ai/sdk` (Claude)
- `xlsx` (Excel parsing)
- `tsx` (TypeScript runner)

Worker reads env from `../dashboard/.env.local` (same file, different cwd).

### Files to create/modify
- `worker/` — NEW directory with all files above
- `shared/types.ts` — NEW, moved from `dashboard/lib/types.ts`
- `dashboard/instrumentation.ts` — remove poller start
- `dashboard/lib/poller.ts` — DELETE (moved to worker)
- `dashboard/lib/gmail.ts` — KEEP in dashboard (used by API routes for auth)
- `ecosystem.config.js` — NEW at repo root
- VPS deploy script update: `pm2 start ecosystem.config.js` instead of
  individual starts

### Acceptance criteria
- `pm2 list` shows arl-dashboard, arl-worker, arl-redact as separate processes
- Stopping arl-worker does not affect arl-dashboard responsiveness
- All 4 pollers still run on their 60s cycle
- Web pages load in <500ms even during active polling cycle

---

## Phase 2 — Sheets Write Queue
**Status:** Requires Phase 1 | ~3 hours

### Problem
When a user approves a batch, the Sheets write happens in a fire-and-forget
background Promise. If it fails (quota error, network blip), it silently
disappears — there's no retry, no visible error, no way to know without opening
the sheet. The user sees "approved" but the sheet may not be updated.

### What to build

**New SQLite table** (add to `lib/db.ts` migration):
```sql
CREATE TABLE IF NOT EXISTS sheets_queue (
  id          TEXT PRIMARY KEY,
  batch_id    TEXT NOT NULL,
  sheet       TEXT NOT NULL,          -- 'load_board' | 'master_list'
  status      TEXT DEFAULT 'pending', -- pending | writing | done | failed
  retries     INTEGER DEFAULT 0,
  error       TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
```

**Approve route** (`app/api/wf1-approve/[id]/route.ts`) — stop calling
`upsertWF1ContainersToLoadBoard` directly. Instead:
1. Mark batch `approved` in DB
2. Insert two rows into `sheets_queue` (one for load_board, one for
   master_list if not team3)
3. Respond with `{ ok: true, status: 'approved', sheetsStatus: 'queued' }`

**worker/sheets-writer.ts** (NEW in Phase 1 worker):
- Polls `sheets_queue WHERE status = 'pending'` every 10s
- Picks up one entry at a time
- Marks it `writing`, calls upsert, marks `done` or increments `retries`
- After 5 retries: marks `failed`
- Exponential backoff: `Math.min(30 * 2 ** retries, 300)` seconds between retries

**New API route** `app/api/wf1-sync-status/[id]/route.ts`:
```typescript
// Returns current sheets_queue state for a batch
{ loadBoard: 'pending' | 'writing' | 'done' | 'failed', masterList: ... }
```

**WF1BatchList.tsx** — after approve, poll `/api/wf1-sync-status/[id]` every
3s until status = done or failed. Show:
- "Syncing to Sheets..." (spinner)
- "✓ Written to Sheets" (green)
- "Write failed — [Retry] button" (red, retry re-queues the entry)

### Acceptance criteria
- Approve responds in <200ms regardless of Sheets API latency
- Failed writes surface in the UI with a retry button
- No silent failures
- After a Sheets quota error (403), entry retries automatically within 60s

---

## Phase 3 — Gmail Push Notifications
**Status:** Requires Phase 1 | Can run in parallel with Phase 2 | ~4 hours

### Problem
4 pollers running every 60s make ~200+ Gmail API calls per hour just checking
for new mail. Most of the time there's nothing new. This burns quota, keeps CPU
elevated, and still has up to 60s latency.

### What to build

**Gmail Pub/Sub push:**
1. Create a Google Cloud Pub/Sub topic `arl-gmail-notifications` in the
   `arl-trans` project
2. Grant `gmail-api-push@system.gserviceaccount.com` publisher role on topic
3. Create subscription with push endpoint `https://arltransops.com/api/gmail-push`
4. Call `gmail.users.watch()` on startup to register the topic

**worker/gmail-watcher.ts** (NEW):
- On startup: calls `gmail.users.watch({ topicName, labelIds: ['INBOX'] })`
- Watch expires every 7 days — re-registers automatically
- Stores expiry timestamp in SQLite to know when to renew

**New dashboard route** `app/api/gmail-push/route.ts` (webhook endpoint):
```typescript
// Google POSTs here when any new Gmail arrives
// Verifies the Pub/Sub token
// Triggers an immediate poll in the worker via SQLite signal table
export async function POST(req) {
  const body = await req.json()
  // Write a 'poll_trigger' row to SQLite signal table
  // Worker reads this table and fires the right poller immediately
  return NextResponse.json({ ok: true })
}
```

**SQLite signal table:**
```sql
CREATE TABLE IF NOT EXISTS poll_signals (
  id         TEXT PRIMARY KEY,
  poller     TEXT NOT NULL,   -- 'wfdo' | 'wf1' | 'team3' | 'eta'
  created_at TEXT NOT NULL,
  processed  INTEGER DEFAULT 0
);
```

Worker checks `poll_signals WHERE processed = 0` every 5s and fires the
relevant poller immediately when a signal appears.

**Fallback:** Keep one 10-minute interval poll per poller type as a catch-all
for missed push notifications.

### Result
- New email arrives → Google pushes notification → webhook → signal → poller
  fires within 2–5 seconds
- No quota burn during quiet periods
- 10-minute fallback ensures nothing is missed

### Acceptance criteria
- New water report email processed within 10 seconds of receipt
- Gmail quota 403 errors gone from logs
- Watch auto-renews every 7 days without manual intervention

---

## Phase 4 — Real-time UI (SSE)
**Status:** Ready to start | No dependencies | ~2 hours | Can run in parallel now

### Problem
`AutoRefresh` calls `router.refresh()` every 30s — a full RSC server roundtrip
whether or not data has changed. On a loaded VPS this causes sluggish navigation.
It also means the UI is always up to 30s stale.

### What to build

**Server-Sent Events endpoint** `app/api/events/route.ts`:
```typescript
export async function GET() {
  const stream = new ReadableStream({
    start(controller) {
      // Send a heartbeat every 30s to keep connection alive
      const hb = setInterval(() => {
        controller.enqueue('data: heartbeat\n\n')
      }, 30_000)

      // Poll SQLite for the latest batch count every 5s
      // If count changed since last check, send a 'refresh' event
      let lastCount = getBatchCount()
      const check = setInterval(() => {
        const current = getBatchCount()
        if (current !== lastCount) {
          lastCount = current
          controller.enqueue('data: refresh\n\n')
        }
      }, 5_000)

      return () => { clearInterval(hb); clearInterval(check) }
    }
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    }
  })
}
```

**Replace `AutoRefresh.tsx`:**
```typescript
'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

export function AutoRefresh() {
  const router = useRouter()
  useEffect(() => {
    const es = new EventSource('/api/events')
    es.onmessage = (e) => {
      if (e.data === 'refresh') router.refresh()
    }
    return () => es.close()
  }, [router])
  return null
}
```

**Result:** The page only refreshes when the server has new data. Navigation is
instant. CPU usage drops because there are no constant 30s server roundtrips.

### Files to modify
- `app/api/events/route.ts` — NEW SSE endpoint
- `components/AutoRefresh.tsx` — Replace polling with EventSource
- `app/page.tsx` — Remove the `· updates every 30 seconds` subtitle

### Acceptance criteria
- Dashboard updates within 5s of a new batch being approved
- CPU usage during idle periods near 0%
- Opening a new page does not pause while a background refresh fires

---

## Deployment Notes for All Phases

**Standard deploy command (from dashboard/):**
```bash
npm run build && node upload-build.mjs
```

**VPS SSH pattern (from dashboard/):**
```js
node -e "
const {Client}=require('ssh2');
const c=new Client();
c.on('ready',()=>c.exec('COMMAND',(e,s)=>{
  s.on('data',d=>process.stdout.write(d));
  s.stderr.on('data',d=>process.stderr.write(d));
  s.on('close',()=>c.end());
})).connect({host:'72.62.199.171',port:22,username:'root',password:'Bugoykini.72893'});
"
```

**VPS paths:**
- App: `/opt/arl-trans/`
- DB: `/opt/arl-trans/dashboard/data/arl.db`
- Tokens: `/opt/arl-trans/dashboard/data/google-tokens.json`
- Env: `/opt/arl-trans/dashboard/.env.local`

**Google Cloud project:** `arl-trans` (project number: 457752279754)
**Gmail account:** `test-app@clarkeysai.com`
**Domain:** `https://arltransops.com`

---

## What Does NOT Change

- SQLite as the database — stays
- Next.js App Router — stays
- WF1 and WF-DO data model — stays
- Column mapping in sheets.ts — stays
- upsert logic (skip blanks, per-cell updates) — stays
- Python redact service — stays
- VPS on Hostinger (72.62.199.171) — stays
