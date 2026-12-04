// ARL-Trans background worker — runs all Gmail pollers as separate intervals.
// Must be started with cwd = dashboard/ so lib files resolve data paths correctly.
// PM2: see ecosystem.config.js at repo root.
import { runDoPoll } from './poller-do'
import { runWF1Poll } from './poller-wf1'
import { runETAUpdatePoll } from './poller-eta'
import { runTeamThreePoll } from './poller-t3'

const POLL_INTERVAL_MS = 60_000

console.log('[worker] Starting — polling every 60s (WF-DO + WF1 + ETA + Team3)')

runDoPoll()
setInterval(runDoPoll, POLL_INTERVAL_MS)

// Stagger pollers 15s apart to avoid simultaneous Gmail API quota spikes
setTimeout(() => { runWF1Poll(); setInterval(runWF1Poll, POLL_INTERVAL_MS) }, 15_000)
setTimeout(() => { runETAUpdatePoll(); setInterval(runETAUpdatePoll, POLL_INTERVAL_MS) }, 30_000)
setTimeout(() => { runTeamThreePoll(); setInterval(runTeamThreePoll, POLL_INTERVAL_MS) }, 45_000)
