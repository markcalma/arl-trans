// Gmail Pub/Sub push notification endpoint.
// Google POSTs here when any new email arrives in the inbox.
// Verifies the token, then inserts poll_signals so the worker fires immediately.
//
// Setup: the Pub/Sub push subscription endpoint must include ?token=<WEBHOOK_SECRET>
// See worker/gmail-watcher.ts for full GCP setup instructions.
import { NextRequest, NextResponse } from 'next/server'
import { insertPollSignal } from '@/lib/db'

export async function POST(req: NextRequest) {
  // Verify shared secret in query param
  const token = req.nextUrl.searchParams.get('token')
  const expected = process.env.WEBHOOK_SECRET
  if (!expected || token !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Parse the Pub/Sub push message
  let emailAddress: string | undefined
  try {
    const body = await req.json() as {
      message?: { data?: string; messageId?: string }
      subscription?: string
    }
    if (body.message?.data) {
      const decoded = Buffer.from(body.message.data, 'base64').toString('utf8')
      const parsed = JSON.parse(decoded) as { emailAddress?: string; historyId?: string }
      emailAddress = parsed.emailAddress
    }
  } catch {
    // Malformed body — still trigger a poll, we just don't know the address
  }

  console.log(`[gmail-push] Push notification received${emailAddress ? ` for ${emailAddress}` : ''} — triggering pollers`)

  // Signal all three email-receiving pollers to fire immediately.
  // The worker's 5s signal check loop picks these up and runs the right poller.
  insertPollSignal('wfdo')
  insertPollSignal('wf1')
  insertPollSignal('team3')

  // Google requires a 2xx response within a few seconds or it retries
  return NextResponse.json({ ok: true })
}
