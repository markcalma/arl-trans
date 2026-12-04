// ARL-Trans background worker — runs all Gmail pollers as separate intervals.
// Must be started with cwd = dashboard/ so lib files resolve data paths correctly.
// PM2: see ecosystem.config.js at repo root.
import { runDoPoll } from './poller-do'
import { runWF1Poll } from './poller-wf1'
import { runETAUpdatePoll } from './poller-eta'
import { runTeamThreePoll } from './poller-t3'
import { runSheetsWriter } from './sheets-writer'
import { startGmailWatcher } from './gmail-watcher'
import { getPendingPollSignals, markPollSignalProcessed } from '../dashboard/lib/db'

// Polling interval — reduce to 600_000 (10 min) after Pub/Sub push is confirmed working.
// Push notifications fire within 2–5s; the interval is a safety-net fallback only.
const POLL_INTERVAL_MS = 60_000

console.log('[worker] Starting — polling every 60s (WF-DO + WF1 + ETA + Team3)')

// --- Pollers ---
runDoPoll()
setInterval(runDoPoll, POLL_INTERVAL_MS)

// Stagger pollers 15s apart to avoid simultaneous Gmail API quota spikes
setTimeout(() => { runWF1Poll(); setInterval(runWF1Poll, POLL_INTERVAL_MS) }, 15_000)
setTimeout(() => { runETAUpdatePoll(); setInterval(runETAUpdatePoll, POLL_INTERVAL_MS) }, 30_000)
setTimeout(() => { runTeamThreePoll(); setInterval(runTeamThreePoll, POLL_INTERVAL_MS) }, 45_000)

// --- Phase 2: Sheets write queue — check every 10s ---
setInterval(() => {
  runSheetsWriter().catch((err) => console.error('[worker] sheets-writer error:', err))
}, 10_000)

// --- Phase 3: Poll signal check (triggered by Gmail push webhook) ---
// When a push notification arrives, the dashboard writes a row to poll_signals.
// This loop picks it up within 5s and fires the appropriate poller immediately.
setInterval(async () => {
  try {
    const signals = getPendingPollSignals()
    if (signals.length === 0) return

    const fired = new Set<string>()
    for (const signal of signals) {
      markPollSignalProcessed(signal.id)
      if (fired.has(signal.poller)) continue // deduplicate within same tick
      fired.add(signal.poller)
      console.log(`[worker] Signal-triggered poll: ${signal.poller}`)
      if (signal.poller === 'wfdo') runDoPoll().catch(() => {})
      else if (signal.poller === 'wf1') runWF1Poll().catch(() => {})
      else if (signal.poller === 'team3') runTeamThreePoll().catch(() => {})
      else if (signal.poller === 'eta') runETAUpdatePoll().catch(() => {})
    }
  } catch (err) {
    // DB not ready yet — ignore
  }
}, 5_000)

// --- Phase 3: Gmail push watch registration ---
startGmailWatcher()
