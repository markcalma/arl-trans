// Runs with cwd = dashboard/ (set in ecosystem.config.js) so process.cwd() paths match lib files.
import { pollETAUpdateEmails } from '../dashboard/lib/gmail'
import { parseETAUpdateEmail } from '../dashboard/lib/claude'
import { insertETAUpdate, etaUpdateGmailIdExists } from '../dashboard/lib/db'
import { updateContainerETA } from '../dashboard/lib/sheets'
import { updateETAStatus } from '../dashboard/lib/poller-status'
import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'

export async function runETAUpdatePoll(force = false): Promise<{ processed: number; error: string | null }> {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.ANTHROPIC_API_KEY) {
    return { processed: 0, error: null }
  }

  const tokensPath = path.join(process.cwd(), 'data', 'google-tokens.json')
  if (!fs.existsSync(tokensPath)) return { processed: 0, error: null }

  let processed = 0
  try {
    const messages = await pollETAUpdateEmails(force)
    if (messages.length === 0) {
      updateETAStatus(0, null)
      return { processed: 0, error: null }
    }
    console.log(`[poller/eta] Found ${messages.length} ETA update email(s)`)

    for (const msg of messages) {
      if (etaUpdateGmailIdExists(msg.gmailId)) continue

      const updates = await parseETAUpdateEmail(msg.subject, msg.body)
      if (updates.length === 0) {
        console.log(`[poller/eta] No container updates parsed from "${msg.subject}" — skipping`)
        continue
      }

      insertETAUpdate({ id: randomUUID(), gmailId: msg.gmailId, subject: msg.subject, sender: msg.sender, updates })

      for (const update of updates) {
        if (!update.containerNumber) continue
        await updateContainerETA(update.containerNumber, {
          newETA: update.newETA,
          lastFreeDay: update.lastFreeDay,
          appointmentDate: update.appointmentDate,
        })
        console.log(`[poller/eta] Updated ETA for ${update.containerNumber} from "${msg.subject}"`)
      }
      processed++
    }
    updateETAStatus(processed, null)
    return { processed, error: null }
  } catch (err) {
    const error = String(err)
    console.error('[poller/eta] Error during ETA poll:', err)
    updateETAStatus(0, error)
    return { processed: 0, error }
  }
}
