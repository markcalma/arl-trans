// Manages the Gmail Pub/Sub push watch registration and poll signal processing.
// Runs with cwd = dashboard/ (set in ecosystem.config.js).
//
// --- GCP Setup (one-time, manual) ---
// Before deploying this module, complete these steps in the GCP Console
// for project "arl-trans" (project number 457752279754):
//
//  1. Enable Pub/Sub API:
//     gcloud services enable pubsub.googleapis.com --project=arl-trans
//
//  2. Create the topic:
//     gcloud pubsub topics create arl-gmail-notifications --project=arl-trans
//
//  3. Grant Gmail push publisher role:
//     gcloud pubsub topics add-iam-policy-binding arl-gmail-notifications \
//       --member=serviceAccount:gmail-api-push@system.gserviceaccount.com \
//       --role=roles/pubsub.publisher \
//       --project=arl-trans
//
//  4. Create push subscription pointing to the dashboard endpoint + WEBHOOK_SECRET:
//     gcloud pubsub subscriptions create arl-gmail-sub \
//       --topic=arl-gmail-notifications \
//       --push-endpoint="https://arltransops.com/api/gmail-push?token=<WEBHOOK_SECRET>" \
//       --project=arl-trans
//
//  5. Set env var on VPS:
//     PUBSUB_TOPIC_NAME=projects/arl-trans/topics/arl-gmail-notifications
//
// Once Pub/Sub is active, reduce POLL_INTERVAL_MS in index.ts from 60s to 600s.
// Push notifications fire within 2–5s of a new email; the 10-min fallback is a safety net.
// ---------------------------------------------------------------------------

import { watchGmailInbox } from '../dashboard/lib/gmail'
import { getWatchExpiry, setWatchState } from '../dashboard/lib/db'

const SERVICE = 'gmail-inbox'
const RENEW_BEFORE_EXPIRY_MS = 24 * 60 * 60 * 1000 // renew 24h before expiry
const TOPIC_NAME = process.env.PUBSUB_TOPIC_NAME ?? ''

async function registerWatch(): Promise<void> {
  if (!TOPIC_NAME) {
    console.log('[gmail-watcher] PUBSUB_TOPIC_NAME not set — push notifications disabled (polling-only mode)')
    return
  }

  try {
    const { expiresAt, historyId } = await watchGmailInbox(TOPIC_NAME)
    setWatchState(SERVICE, expiresAt, historyId)
    console.log(`[gmail-watcher] Watch registered — expires ${expiresAt}`)
  } catch (err) {
    console.error('[gmail-watcher] Failed to register watch (Pub/Sub may not be configured yet):', String(err))
    // Non-fatal — pollers continue running on their interval fallback
  }
}

async function renewIfNeeded(): Promise<void> {
  if (!TOPIC_NAME) return
  const expiry = getWatchExpiry(SERVICE)
  if (!expiry) {
    await registerWatch()
    return
  }
  const expiryMs = new Date(expiry).getTime()
  if (expiryMs - Date.now() < RENEW_BEFORE_EXPIRY_MS) {
    console.log('[gmail-watcher] Watch expiring soon — renewing')
    await registerWatch()
  }
}

export function startGmailWatcher(): void {
  // Register watch on startup (async, non-blocking)
  registerWatch().catch(() => {})

  // Check renewal every hour
  setInterval(() => {
    renewIfNeeded().catch((err) => console.error('[gmail-watcher] Renewal check error:', err))
  }, 60 * 60 * 1000)
}
